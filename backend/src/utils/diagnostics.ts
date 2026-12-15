import { AsyncLocalStorage } from 'node:async_hooks';

export type Trace = { requestId?: string; workerId?: string; executionId?: string };
export const trace = new AsyncLocalStorage<Trace>();

// Arbitrary provider responses and workflow fields must never end up in the
// metadata. Preserve counts and correlation fields even on failed requests.
const sensitive = /password|secret|token|authorization|cookie|api[_-]?key|credential|(?:url|uri)$|headers|stack|(?:input|output)(?:data|s)?$|^((raw)?(request|response|payload|data|body)|params|query|triggerData|nodeParameters|parameters|result|results|details?|cause|values?|error|errors|errorMessage|reason|config|settings)$/i;

function cleanText(text: string) {
  return text.replace(/\b(?:https?|postgres(?:ql)?|rediss?):\/\/[^\s]+/gi, '[url]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,]+/gi, '[authorization]')
    .replace(/\b(password|secret|token|api[_-]?key|authorization|cookie)\s*[:=]\s*[^\s,]+/gi, '[redacted]');
}

export function diagnosticJSON(record: Record<string, unknown>) {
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
