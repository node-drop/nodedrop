const { AgentStateManager, ToolCallTracker, AgentErrorHandler } = require('../utils/agentLoopUtilities');

module.exports = {

  /**
   * Execute task from Supervisor
   * This is the main method called by the Supervisor Agent
   *
   * @param {string} task - The task/message to process
   * @param {Object} options - Execution options from Supervisor
   * @param {string} options.context - Additional context for the task
   * @param {Object} options.sharedContext - Results from other agents
   * @param {string} options.sessionId - Session ID for memory
   * @param {Object} options.fallbackModel - Supervisor's model to use if worker has none (legacy)
   * @returns {Promise<Object>} Execution result
   */
  executeTask: async function(task, options = {}) {
    const startTime = Date.now();
    let timeoutHandle = null, timeout = 120000;

    this.logger?.info('[Worker Agent] Executing task', {
      agentName: this.getNodeParameter?.('name') || 'Worker',
      task: task.substring(0, 100),
      hasContext: !!options.context,
      hasSharedContext: !!options.sharedContext,
      hasNestedInputData: !!this._inputData && Object.keys(this._inputData).length > 0,
    });

    // Initialize state manager and tool tracker
    const sessionId = options.sessionId || `worker_${Date.now()}`;
    const maxIterations = this.getNodeParameter?.('maxIterations') || 10;
    const stateManager = new AgentStateManager(sessionId, maxIterations);
    const toolTracker = new ToolCallTracker();

    try {
      // Get configuration
      const systemPrompt = this.getNodeParameter?.('systemPrompt') || 'You are a helpful AI assistant.';
      const nodeOptions = this.getNodeParameter?.('options') || {};

      const toolChoice = nodeOptions.toolChoice || 'auto';
      const includeSharedContext = nodeOptions.includeSharedContext !== false;
      timeout = nodeOptions.timeout || 120000;

      // Build user message with context
      let userMessage = task;

      if (options.context) {
        userMessage = `Context: ${options.context}\n\nTask: ${task}`;
      }

      // Add shared context from other agents
      if (includeSharedContext && options.sharedContext?.previousResults?.length > 0) {
        const relevantResults = options.sharedContext.previousResults
          .slice(-3)
          .filter(r => r.result != null)
          .map(r => `[${r.agentName}]: ${String(r.result).substring(0, 300)}`)
          .join('\n\n');
        if (relevantResults) {
          userMessage += `\n\n---\nRelevant findings from team members:\n${relevantResults}`;
        }
      }

      // Discover model from nested service connections
      let modelNode = null;
      try {
        modelNode = await this._discoverModelNode();
        this.logger?.info('[Worker Agent] Discovered own model node');
      } catch (error) {
        const modelError = AgentErrorHandler.handleModelError(error);
        this.logger?.warn('[Worker Agent] Failed to discover model', {
          error: modelError.message,
          type: modelError.type,
          recoverable: modelError.recoverable,
        });

        // Fallback to supervisor's model if provided
        if (options.fallbackModel) {
          modelNode = options.fallbackModel;
          this.logger?.info('[Worker Agent] Using supervisor model as fallback');
        } else if (modelError.recoverable) {
          throw new Error(`Model discovery failed (recoverable): ${modelError.message}`);
        } else {
          throw new Error(`Model discovery failed: ${modelError.message}`);
        }
      }

      if (!modelNode) {
        throw new Error('No model available. Connect a Model node to the Worker Agent.');
      }

      // Discover memory node for conversation history
      let memoryNode = null;
      try {
        memoryNode = await this._discoverMemoryNode();
        if (memoryNode) {
          this.logger?.info('[Worker Agent] Discovered memory node');
        }
      } catch (error) {
        const memoryError = AgentErrorHandler.handleMemoryError(error);
        this.logger?.warn('[Worker Agent] Memory discovery failed', {
          error: memoryError.message,
          type: memoryError.type,
        });
        // Continue without memory - it's optional
      }

      // Discover tools from nested service connections
      let toolNodes = [];
      try {
        toolNodes = await this._discoverToolNodes();
        this.logger?.info('[Worker Agent] Discovered tools', { count: toolNodes.length });
      } catch (error) {
        this.logger?.warn('[Worker Agent] No tools available', { error: error.message });
      }

      // Build messages - load from memory if available
      const messages = [
        { role: 'system', content: systemPrompt },
      ];

      // Load conversation history from memory
      if (memoryNode && options.sessionId) {
        try {
          const history = await memoryNode.getMessages(options.sessionId);
          if (history && history.length > 0) {
            messages.push(...history);
            this.logger?.info('[Worker Agent] Loaded conversation history', {
              messageCount: history.length,
            });
          }
        } catch (error) {
          const memoryError = AgentErrorHandler.handleMemoryError(error);
          this.logger?.warn('[Worker Agent] Failed to load memory', {
            error: memoryError.message,
          });
          // Continue without history
        }
      }

      // Add current user message
      messages.push({ role: 'user', content: userMessage });

      // Get tool definitions
      const tools = toolNodes.map(node => node.getDefinition());

      // Execute agent loop with proper timeout handling
      const timeoutPromise = new Promise((_, reject) => {
        timeoutHandle = setTimeout(() => {
          const timeoutError = AgentErrorHandler.handleTimeout(timeout);
          reject(new Error(timeoutError.message));
        }, timeout);
      });

      const executionPromise = this._executeAgentLoop(
        modelNode,
        messages,
        tools,
        toolNodes,
        toolChoice,
        stateManager,
        toolTracker
      );

      const result = await Promise.race([executionPromise, timeoutPromise]);

      // Clear timeout if execution completed
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }

      // Mark state as completed
      stateManager.markCompleted();

      // Save conversation to memory
      if (memoryNode && options.sessionId) {
        try {
          // Save user message
          await memoryNode.addMessage(options.sessionId, {
            role: 'user',
            content: userMessage,
          });

          // Save assistant response
          await memoryNode.addMessage(options.sessionId, {
            role: 'assistant',
            content: result.response,
          });

          this.logger?.info('[Worker Agent] Saved conversation to memory');
        } catch (error) {
          const memoryError = AgentErrorHandler.handleMemoryError(error);
          this.logger?.warn('[Worker Agent] Failed to save to memory', {
            error: memoryError.message,
          });
          // Don't fail the execution if memory save fails
        }
      }

      const duration = Date.now() - startTime;

      // Get execution metadata
      const stateMetadata = stateManager.getMetadata();
      const toolSummary = toolTracker.getSummary();

      this.logger?.info('[Worker Agent] Task completed', {
        agentName: this.getNodeParameter?.('name') || 'Worker',
        duration,
        iterations: result.iterations,
        toolsUsed: result.toolsUsed,
        toolCallStats: toolSummary,
      });

      return {
        success: true,
        response: result.response,
        agentName: this.getNodeParameter?.('name') || 'Worker Agent',
        metadata: {
          iterations: result.iterations,
          toolsUsed: result.toolsUsed,
          duration,
          state: stateMetadata,
          toolStats: toolSummary,
        },
      };

    } catch (error) {
      const duration = Date.now() - startTime;

      // Clear timeout on error
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }

      // Mark state as failed
      stateManager.markFailed();

      // Handle error with proper classification
      const errorInfo = error.message?.includes('timed out')
        ? AgentErrorHandler.handleTimeout(timeout)
        : AgentErrorHandler.handleModelError(error);

      const stateMetadata = stateManager.getMetadata();
      const toolSummary = toolTracker.getSummary();

      this.logger?.error('[Worker Agent] Task failed', {
        agentName: this.getNodeParameter?.('name') || 'Worker',
        error: errorInfo.message,
        errorType: errorInfo.type,
        recoverable: errorInfo.recoverable,
        duration,
        state: stateMetadata,
        toolStats: toolSummary,
      });

      return {
        success: false,
        error: errorInfo.message,
        errorType: errorInfo.type,
        recoverable: errorInfo.recoverable,
        agentName: this.getNodeParameter?.('name') || 'Worker Agent',
        metadata: {
          duration,
          state: stateMetadata,
          toolStats: toolSummary,
        },
      };
    }
  },

  /**
   * Execute the agent loop
   * @private
   */
  _executeAgentLoop: async function(modelNode, messages, tools, toolNodes, toolChoice, stateManager, toolTracker) {
    let iteration = 0;
    const toolsUsed = [];

    while (iteration < stateManager.maxIterations) {
      iteration++;
      stateManager.incrementIteration();

      // Emit node-started for the model
      this._emitNodeEvent('node-started', modelNode, { nodeName: 'Model' });

      // Call model with retry logic for recoverable errors
      const modelCallStart = Date.now();
      let response;
      let retryAttempt = 0;
      const maxRetries = 3;

      while (retryAttempt < maxRetries) {
        try {
          response = await modelNode.chat(
            messages,
            toolChoice === 'none' ? [] : tools,
            toolChoice === 'none' ? undefined : toolChoice
          );
          break; // Success - exit retry loop
        } catch (error) {
          const errorInfo = AgentErrorHandler.handleModelError(error);

          // Check if error is recoverable and we have retries left
          if (errorInfo.recoverable && retryAttempt < maxRetries - 1) {
            retryAttempt++;
            const delay = AgentErrorHandler.getRetryDelay(errorInfo, retryAttempt);

            this.logger?.warn('[Worker Agent] Model call failed, retrying', {
              error: errorInfo.message,
              errorType: errorInfo.type,
              retryAttempt,
              delayMs: delay,
            });

            // Wait before retrying
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }

          // Non-recoverable error or max retries reached
          this._emitNodeEvent('node-failed', modelNode, {
            nodeName: 'Model',
            error: { message: errorInfo.message, type: errorInfo.type },
          });

          throw new Error(`Model error (${errorInfo.type}): ${errorInfo.message}`);
        }
      }

      const modelCallDuration = Date.now() - modelCallStart;

      // Emit node-completed for the model
      this._emitNodeEvent('node-completed', modelNode, { nodeName: 'Model' });

      // Log model call for frontend Logs tab
      if (this.logCall) {
        this.logCall('Model', {
          messageCount: messages.length,
          toolCount: tools.length,
          iteration,
        }, {
          hasToolCalls: !!(response.toolCalls && response.toolCalls.length > 0),
          contentLength: response.content?.length || 0,
        }, modelCallDuration);
      }

      // Add assistant message to state
      stateManager.addMessage({
        role: 'assistant',
        content: response.content,
        tool_calls: response.toolCalls,
      });

      // No tool calls - we have final answer
      if (!response.toolCalls || response.toolCalls.length === 0) {
        return {
          response: response.content,
          iterations: iteration,
          toolsUsed,
        };
      }

      // Process tool calls
      for (const toolCall of response.toolCalls) {
        const toolCallId = toolCall.id || `call_${Date.now()}`;

        // Start tracking this tool call
        const trackingId = toolTracker.startTracking(toolCall.name, toolCall.arguments);

        // Add assistant message with tool call
        messages.push({
          role: 'assistant',
          content: response.content || null,
          tool_calls: [{
            id: toolCallId,
            type: 'function',
            function: {
              name: toolCall.name,
              arguments: JSON.stringify(toolCall.arguments),
            },
          }],
        });

        // Execute tool
        const toolResult = await this._executeToolCall(toolCall, toolNodes);

        // Complete tracking
        toolTracker.completeTracking(trackingId, toolResult);

        // Record tool usage in state
        stateManager.recordToolUsage(toolCall.name);

        if (!toolsUsed.includes(toolCall.name)) {
          toolsUsed.push(toolCall.name);
        }

        // Add tool result to messages and state
        const toolMessage = {
          role: 'tool',
          content: JSON.stringify(toolResult),
          tool_call_id: toolCallId,
        };
        messages.push(toolMessage);
        stateManager.addMessage(toolMessage);
      }
    }

    // Max iterations reached
    stateManager.markMaxIterations();
    const maxIterError = AgentErrorHandler.handleMaxIterations(stateManager.maxIterations);
    this.logger?.warn('[Worker Agent] Max iterations reached', {
      iterations: iteration,
      toolsUsed,
      stateMetadata: stateManager.getMetadata(),
      toolStats: toolTracker.getSummary(),
    });

    const lastAssistant = messages.filter(m => m.role === 'assistant').pop();
    return {
      response: lastAssistant?.content || maxIterError.message,
      iterations: iteration,
      toolsUsed,
      maxIterationsReached: true,
    };
  },
};
