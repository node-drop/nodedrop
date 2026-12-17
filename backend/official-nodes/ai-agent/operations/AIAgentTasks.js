module.exports = {

  /**
   * Execute a tool call
   * @private
   * @param {Object} toolCall - Tool call from model
   * @param {Array} toolNodes - Available tool nodes
   * @param {Object} stateManager - Agent state manager
   * @returns {Promise<Object>} Tool result
   */
  _executeToolCall: async function(toolCall, toolNodes, stateManager) {
    const startTime = Date.now();

    // Find matching Tool node by name
    const toolNode = toolNodes.find(node => {
      const definition = node.getDefinition();
      return definition.name === toolCall.name;
    });

    if (!toolNode) {
      const error = `Tool '${toolCall.name}' not found. Available tools: ${toolNodes.map(n => n.getDefinition().name).join(', ')}`;
      const duration = Date.now() - startTime;

      // Log tool not found error
      this.logCall(toolCall.name, toolCall.arguments, null, duration, { error, type: 'tool-call' });

      return {
        success: false,
        error,
      };
    }

    // Get tool definition for validation
    const toolDefinition = toolNode.getDefinition();

    // Validate tool arguments against JSON Schema
    const validation = this._validateToolArguments(
      toolCall.arguments,
      toolDefinition.parameters
    );

    if (!validation.valid) {
      const error = `Tool argument validation failed: ${validation.error}`;
      const duration = Date.now() - startTime;

      // Log validation failure
      this.logCall(toolCall.name, toolCall.arguments, null, duration, { error, type: 'tool-call' });

      return {
        success: false,
        error,
      };
    }

    // Record tool usage
    stateManager.recordToolUsage(toolCall.name);

    // Emit node-started event when tool is actually executed
    this._emitNodeEvent('node-started', toolNode, {
      nodeName: toolDefinition.name,
    });

    // Execute the tool
    try {
      this.logger?.info('[AI Agent] Executing tool', {
        toolName: toolCall.name,
        arguments: toolCall.arguments,
      });

      const result = await toolNode.executeTool(toolCall.arguments);
      const duration = Date.now() - startTime;

      this.logger?.info('[AI Agent] Tool execution completed', {
        toolName: toolCall.name,
        success: result.success !== false,
        duration,
      });

      // Log successful tool execution
      this.logCall(toolCall.name, toolCall.arguments, result, duration, { type: 'tool-call' });

      // Emit node-completed event after successful execution
      this._emitNodeEvent('node-completed', toolNode, {
        nodeName: toolDefinition.name,
      });

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = `Tool execution error: ${error.message}`;

      this.logger?.error('[AI Agent] Tool execution failed', {
        toolName: toolCall.name,
        error: errorMessage,
        duration,
      });

      // Log tool execution failure
      this.logCall(toolCall.name, toolCall.arguments, null, duration, { error: errorMessage, type: 'tool-call' });

      // Emit node-failed event when tool execution fails
      this._emitNodeEvent('node-failed', toolNode, {
        nodeName: toolDefinition.name,
        error: { message: error.message },
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },
};
