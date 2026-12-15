const { z } = require('zod');

module.exports = {

  /**
   * Format the agent output based on the specified format
   * @private
   * @param {Object} result - Agent execution result
   * @param {string} format - Output format ('text', 'json', 'structured', 'full')
   * @returns {Object|string} Formatted output
   */
  _formatOutput: function(result, format) {
    switch (format) {
      case 'text':
        // Return only the response text
        return result.response;

      case 'json':
        // Return structured JSON response
        return {
          response: result.response,
          success: true,
        };

      case 'structured':
        // Return the structured data directly (already validated against schema)
        // The response should be a JSON object matching the schema
        return result.structuredData || result.response;

      case 'full':
        // Return response with full metadata
        return {
          response: result.response,
          success: true,
          metadata: {
            iterations: result.metadata.iterations,
            toolsUsed: result.metadata.toolsUsed,
            toolCalls: result.metadata.toolCalls.map(tc => ({
              toolName: tc.toolName,
              success: tc.result?.success,
              duration: tc.duration,
            })),
            totalTokens: result.metadata.totalTokens,
            duration: result.metadata.duration,
            finishReason: result.metadata.finishReason,
            status: result.metadata.status,
          },
        };

      default:
        // Default to text format
        return result.response;
    }
  },

  /**
   * Convert JSON Schema to Zod schema
   * @private
   * @param {Object} schema - JSON Schema definition
   * @returns {Object} Zod schema
   */
  _jsonSchemaToZod: function(schema) {
    if (!schema.properties) {
      return z.object({});
    }

    const zodShape = {};

    for (const [key, prop] of Object.entries(schema.properties)) {
      let zodType;

      switch (prop.type) {
        case 'string':
          zodType = z.string();
          break;
        case 'number':
          zodType = z.number();
          break;
        case 'boolean':
          zodType = z.boolean();
          break;
        case 'array':
          zodType = z.array(z.any());
          break;
        case 'object':
          zodType = z.object({}).passthrough();
          break;
        default:
          zodType = z.any();
      }

      // Make optional if not in required array
      if (!schema.required || !schema.required.includes(key)) {
        zodType = zodType.optional();
      }

      zodShape[key] = zodType;
    }

    return z.object(zodShape);
  },

  /**
   * Validate tool arguments against JSON Schema
   * @private
   * @param {Object} args - Tool arguments to validate
   * @param {Object} schema - JSON Schema definition
   * @returns {Object} Validation result
   */
  _validateToolArguments: function(args, schema) {
    try {
      const zodSchema = this._jsonSchemaToZod(schema);
      zodSchema.parse(args);
      return { valid: true };
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors = error.errors.map(err => {
          const field = err.path.join('.') || 'root';
          return `${field}: ${err.message}`;
        }).join(', ');

        return {
          valid: false,
          error: `Validation failed: ${errors}`,
        };
      }

      // Fallback to basic validation if Zod conversion fails
      this.logger?.warn('[AI Agent] Zod validation failed, using basic validation', {
        error: error.message,
      });

      // Basic validation - check required fields
      if (schema.required && Array.isArray(schema.required)) {
        for (const requiredField of schema.required) {
          if (!(requiredField in args)) {
            return {
              valid: false,
              error: `Missing required parameter: ${requiredField}`,
            };
          }
        }
      }

      return { valid: true };
    }
  },
};
