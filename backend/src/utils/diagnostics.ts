import { AsyncLocalStorage } from 'node:async_hooks';

export type Trace = { requestId?: string; workerId?: string; executionId?: string };
export const trace = new AsyncLocalStorage<Trace>();

// Arbitrary provider responses and workflow fields must never end up in the
// metadata. Preserve counts and correlation fields even on failed requests.
const sensitive = /password|secret|token|authorization|cookie|^state$|^availableStates$|api[_-]?key|credential|(?:url|uri)$|headers|stack|(?:input|output)(?:data|s)?$|^((raw)?(request|response|payload|data|body)|params|query|triggerData|nodeParameters|parameters|result|results|details?|cause|values?|error|errors|errorMessage|reason|config|settings)$/i;

function cleanText(text: string) {
  return text.replace(/\b(?:https?|postgres(?:ql)?|rediss?):\/\/[^\s]+/gi, '[url]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,]+/gi, '[authorization]')
    .replace(/\b(password|secret|token|api[_-]?key|authorization|cookie)\s*[:=]\s*[^\s,]+/gi, '[redacted]');
}

// Only fields with a known shape can be exported in production. In particular,
// nested provider values and arbitrary exception strings are not log messages.
const operationalMessages = new Set([
  "HTTP request", "[ExecutionWorker] Processing job", "API draining", "Server closed",
  "Worker heartbeat unavailable", "Workspace audit write failed", "Audit retention cleanup failed",
  "Database connection failed:", "Database connection successful", "Redis adapter unavailable, running in single-server mode",
  "API drain exceeded 45 seconds", "Socket authentication failed:", "OAuth callback error:",
]);

export function operationalRecord(record: Record<string, unknown>) {
  const clean: Record<string, unknown> = {};
  for (const key of ["level", "service", "revision", "requestId", "executionId", "workerId", "workflowId", "method"]) {
    const value = record[key];
    if (typeof value === "string" && /^[a-zA-Z0-9_:.~-]{1,128}$/.test(value)) clean[key] = value;
  }
  for (const key of ["duration", "status", "completedNodes", "totalNodes", "attemptsMade", "activeJobs", "elapsedMs"]) {
    if (Number.isFinite(record[key])) clean[key] = record[key];
  }
  if (typeof record.timestamp === "string" && /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(record.timestamp)) clean.timestamp = record.timestamp;
  const message = String(record.message);
  clean.message = operationalMessages.has(message) ? message : "Application event";
  if (message === "HTTP request" && typeof record.path === "string" && /^[/a-zA-Z0-9_:.?-]+$/.test(record.path)) clean.path = record.path;
  return clean;
}

export function diagnosticJSON(record: Record<string, unknown>) {
  if (process.env.NODE_ENV === "production") return JSON.stringify(operationalRecord(record));
  const seen = new WeakSet();
  return JSON.stringify(record, function (key, value) {
    if (sensitive.test(key) || value instanceof Error || (key === 'message' && this !== record)) return '[redacted]';
    if (typeof value === 'string') return cleanText(value);
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) return '[circular]';
      seen.add(value);
    }
    return value;
  });
}
