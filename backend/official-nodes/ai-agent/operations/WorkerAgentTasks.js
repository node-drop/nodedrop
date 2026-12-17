module.exports = {


  /**
   * Execute a tool call
   * @private
   */
  _executeToolCall: async function(toolCall, toolNodes) {
    const toolNode = toolNodes.find(node => {
      const definition = node.getDefinition();
      return definition.name === toolCall.name;
    });

    if (!toolNode) {
      return {
        success: false,
        error: `Tool '${toolCall.name}' not found`,
      };
    }

    const startTime = Date.now();

    // Emit node-started for the tool
    this._emitNodeEvent('node-started', toolNode, { nodeName: toolCall.name });

    try {
      const result = await toolNode.executeTool(toolCall.arguments);
      const duration = Date.now() - startTime;

      // Emit node-completed for the tool
      this._emitNodeEvent('node-completed', toolNode, { nodeName: toolCall.name });

      // Log tool call for frontend Logs tab
      if (this.logCall) {
        this.logCall(toolCall.name, toolCall.arguments, result, duration, { type: 'tool-call' });
      }

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;

      // Emit node-failed for the tool
      this._emitNodeEvent('node-failed', toolNode, {
        nodeName: toolCall.name,
        error: { message: error.message },
      });

      // Log failed tool call for frontend Logs tab
      if (this.logCall) {
        this.logCall(toolCall.name, toolCall.arguments, null, duration, { error: error.message, type: 'tool-call' });
      }

      return {
        success: false,
        error: `Tool execution error: ${error.message}`,
      };
    }
  },
};
