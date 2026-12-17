import { positiveSetting } from "../services/execution/Limits";
import winston from 'winston';

import { diagnosticJSON, trace } from './diagnostics';

const rotation = {
  maxsize: positiveSetting('LOG_FILE_BYTES', 10485760),
  maxFiles: positiveSetting('LOG_FILE_COUNT', 5, 100),
};

// Framework and provider console output can bypass the structured serializer.
// Preserve startup diagnostics and suppress raw request/job arguments.
if (process.env.NODE_ENV === "production") {
  for (const level of ["log", "info", "debug", "warn", "error", "trace", "dir"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      if (!trace.getStore()) return original(...args);
      if (level === "warn" || level === "error") {
        original(diagnosticJSON({ ...trace.getStore(), level, message: "Application event" }));
      }
    };
  }
}

// Stamp before transports write asynchronously, while the originating request
// or worker context is still active.
const correlation = winston.format(info => Object.assign(info, trace.getStore(), {
  revision: process.env.GIT_SHA || 'unknown',
}));

// Create base logger instance
const baseLogger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    correlation(),
    winston.format.printf(info => diagnosticJSON(info))
  ),
  defaultMeta: { service: 'node-drop-backend' },
  transports: [
    // Write all logs with importance level of `error` or less to `error.log`
    new winston.transports.File({ ...rotation, filename: 'logs/error.log', level: 'error' }),
    // Write all logs with importance level of `info` or less to `combined.log`
    new winston.transports.File({ ...rotation, filename: 'logs/combined.log' }),
  ],
})

// Keep console diagnostics subject to the same filtering as log files.
if (process.env.NODE_ENV !== 'production') {
  baseLogger.add(new winston.transports.Console({
    format: winston.format.printf(info => diagnosticJSON(info))
  }))
}

/**
 * Performance timing storage
 */
const timers = new Map<string, number>();

/**
 * Enhanced logger with convenience methods and performance utilities
 */
// Catch clauses supply unknown values. Normalize once at the logging boundary.
function errorFields(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  if (value instanceof Error) return { error: value };
  return typeof value === "object" ? { ...value } : { error: String(value) };
}

export const logger = {
  // Standard logging methods
  error: (message: string, cause?: unknown) => baseLogger.error(message, errorFields(cause)),
  warn: (message: string, cause?: unknown) => baseLogger.warn(message, errorFields(cause)),
  info: (message: string, meta?: Record<string, any>) => baseLogger.info(message, meta),
  debug: (message: string, meta?: Record<string, any>) => baseLogger.debug(message, meta),
  
  /**
   * Start a performance timer
   * @param label - Unique label for the timer
   */
  time: (label: string) => {
    timers.set(label, Date.now());
  },
  
  /**
   * End a performance timer and log the duration
   * @param label - Label of the timer to end
   */
  timeEnd: (label: string) => {
    const startTime = timers.get(label);
    if (startTime) {
      const duration = Date.now() - startTime;
      timers.delete(label);
      baseLogger.debug(`Timer ${label}: ${duration}ms`, { duration, label });
    } else {
      baseLogger.warn(`Timer ${label} was never started`);
    }
  },
  
  /**
   * Log execution-related events with structured data
   */
  execution: (data: {
    executionId: string;
    nodeId?: string;
    status?: string;
    duration?: number;
    error?: Error;
    [key: string]: any;
  }) => {
    const { executionId, nodeId, status, duration, error, ...rest } = data;
    const message = `Execution ${executionId}${nodeId ? ` - Node ${nodeId}` : ''}${status ? ` - ${status}` : ''}`;
    
    if (error) {
      baseLogger.error(message, { executionId, nodeId, status, duration, error, ...rest });
    } else {
      baseLogger.debug(message, { executionId, nodeId, status, duration, ...rest });
    }
  },
  
  /**
   * Log workflow-related events
   */
  workflow: (data: {
    workflowId: string;
    action: string;
    userId?: string;
    [key: string]: any;
  }) => {
    const { workflowId, action, ...rest } = data;
    baseLogger.info(`Workflow ${workflowId} - ${action}`, { workflowId, action, ...rest });
  },
  
  /**
   * Log API request/response
   */
  http: (data: {
    method: string;
    path: string;
    status?: number;
    duration?: number;
    userId?: string;
    [key: string]: any;
  }) => {
    const { method, path, status, duration, ...rest } = data;
    const message = 'HTTP request';
    
    if (status && status >= 400) {
      baseLogger.warn(message, { method, path, status, duration, ...rest });
    } else {
      baseLogger.info(message, { method, path, status, duration, ...rest });
    }
  },
  
  /**
   * Access to the underlying Winston logger for advanced use cases
   */
  _winston: baseLogger,
};

export default logger