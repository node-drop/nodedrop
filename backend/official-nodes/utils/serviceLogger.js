/**
 * Service Logger Utility
 *
 * Provides automatic logging functionality for service and tool nodes to emit
 * detailed execution logs that appear in the frontend Logs tab.
 *
 * This utility is automatically injected into all node execution contexts,
 * so nodes can use logging methods without importing anything.
 *
 * Usage in nodes:
 * ```javascript
 * // Automatic logging is injected - just use the methods:
 *
 * // Log a service call
 * this.logServiceCall('OpenAI', input, output, duration);
 *
 * // Log an API call
 * this.logApiCall('POST /api/endpoint', input, output, duration, statusCode);
 *
 * // Log a tool call
 * this.logToolCall('Web Search', input, output, duration);
 *
 * // Wrap a function with automatic logging
 * const result = await this.withServiceLogging('OpenAI', async () => {
 *   return await callOpenAI(params);
 * }, params);
 * ```
 */

/**
 * Emit a service call log
 * @param {Object} context - Node execution context (this)
 * @param {Object} logData - Log data
 * @param {string} logData.type - Type of log ('service-call', 'tool-call', 'api-call', etc.)
 * @param {string} logData.serviceName - Name of the service/tool
 * @param {any} logData.input - Input data
 * @param {any} logData.output - Output data
 * @param {boolean} logData.success - Whether the call was successful
 * @param {number} logData.duration - Duration in milliseconds
 * @param {string} [logData.error] - Error message if failed
 * @param {number} [logData.statusCode] - HTTP status code (for API calls)
 */
function emitServiceLog(context, logData) {
  if (!global.realtimeExecutionEngine) {
    return;
  }

  const logEntry = {
    executionId: context._executionId,
    nodeId: context._serviceNodeId || context._nodeId,
    level: logData.success ? 'info' : 'error',
    message: `${logData.type}: ${logData.serviceName}`,
    timestamp: new Date().toISOString(),
    data: {
      serviceCall: {
        type: logData.type,
        name: logData.serviceName,
        input: logData.input,
        output: logData.output,
        error: logData.error,
        success: logData.success,
        duration: logData.duration,
        statusCode: logData.statusCode,
      },
    },
  };

  context.logger?.debug(`[ServiceLogger] Emitting ${logData.type} log`, {
    serviceName: logData.serviceName,
    success: logData.success,
    duration: logData.duration,
  });

  global.realtimeExecutionEngine.emit('execution-log', logEntry);
}

/**
 * Emit a tool call log (alias for emitServiceLog with type='tool-call')
 * @param {Object} context - Node execution context (this)
 * @param {Object} logData - Log data
 */
function emitToolLog(context, logData) {
  emitServiceLog(context, {
    ...logData,
    type: 'tool-call',
  });
}

/**
 * Emit an API call log (alias for emitServiceLog with type='api-call')
 * @param {Object} context - Node execution context (this)
 * @param {Object} logData - Log data
 */
function emitApiLog(context, logData) {
  emitServiceLog(context, {
    ...logData,
    type: 'api-call',
  });
}

/**
 * Create a timing wrapper for service calls
 * Automatically tracks duration and emits logs
 *
 * @param {Object} context - Node execution context (this)
 * @param {string} serviceName - Name of the service
 * @param {Function} fn - Async function to execute
 * @param {any} input - Input data to log
 * @returns {Promise<any>} Result of the function
 */
async function withServiceLogging(context, serviceName, fn, input) {
  const startTime = Date.now();

  try {
    const output = await fn();
    const duration = Date.now() - startTime;

    emitServiceLog(context, {
      type: 'service-call',
      serviceName,
      input,
      output,
      success: true,
      duration,
    });

    return output;
  } catch (error) {
    const duration = Date.now() - startTime;

    emitServiceLog(context, {
      type: 'service-call',
      serviceName,
      input,
      output: null,
      success: false,
      duration,
      error: error.message,
    });

    throw error;
  }
}

/**
 * Inject logging methods into node execution context
 * This is called automatically by NodeService for all nodes
 *
 * @param {Object} context - Node execution context
 * @returns {Object} Context with logging methods added
 */
function injectLoggingMethods(context) {
  // Main logging method - handles all types of calls
  context.logCall = function(name, input, output, duration, options = {}) {
    const { error = null, statusCode = null, type = 'service-call' } = options;

    emitServiceLog(context, {
      type,
      serviceName: name,
      input,
      output,
      success: !error,
      duration,
      error,
      statusCode,
    });
  };

  // Automatic wrapper with timing
  context.withServiceLogging = async function(serviceName, fn, input) {
    return withServiceLogging(context, serviceName, fn, input);
  };

  return context;
}

module.exports = {
  emitServiceLog,
  emitToolLog,
  emitApiLog,
  withServiceLogging,
  injectLoggingMethods,
};
