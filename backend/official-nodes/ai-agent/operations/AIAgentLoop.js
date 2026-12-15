const { AgentStateManager, ToolCallTracker, AgentErrorHandler } = require('../utils/agentLoopUtilities');

module.exports = {

  /**
   * NOTE: Old logging methods have been removed.
   * Use the simplified logging API injected by NodeService:
   *
   * - this.logCall(name, input, output, duration, options)
   *   Main method for all logging. Options: { error, statusCode, type }
   *
   * - this.withServiceLogging(serviceName, asyncFn, input)
   *   Automatic wrapper with timing and error handling
   */

  /**
   * Call model with retry logic
   * @private
   * @param {Object} modelNode - Model node instance
   * @param {Object} stateManager - Agent state manager
   * @param {Array} tools - Available tools
   * @param {string} toolChoice - Tool choice setting
   * @param {Object} outputSchema - Output schema for structured responses
   * @param {string} schemaName - Schema name
   * @param {string} schemaDescription - Schema description
   * @returns {Promise<Object>} Model response
   */
  _callModelWithRetry: async function(
    modelNode,
    stateManager,
    tools,
    toolChoice,
    outputSchema,
    schemaName,
    schemaDescription
  ) {
    const maxRetries = 2;
    let retryCount = 0;
    const startTime = Date.now();

    this._emitNodeEvent('node-started', modelNode, { nodeName: 'Model' });

    while (retryCount <= maxRetries) {
      try {
        const messages = stateManager.getMessages();
        const shouldUseTools = tools.length > 0 && toolChoice !== 'none';

        // Prepare chat options
        const chatOptions = {
          tools: shouldUseTools ? tools : [],
          toolChoice: shouldUseTools ? toolChoice : undefined,
        };

        // Add structured output schema if provided
        if (outputSchema) {
          chatOptions.responseFormat = {
            type: 'json_schema',
            json_schema: {
              name: schemaName || 'response',
              description: schemaDescription || 'Structured response from the agent',
              schema: outputSchema,
              strict: true,
            },
          };
        }

        this.logger?.debug('[AI Agent] Calling model', {
          messageCount: messages.length,
          toolCount: tools.length,
          toolChoice,
        });

        // Prepare input for logging (sanitize messages to avoid huge logs)
        const recentMessages = messages.slice(-3).map(msg => ({
          role: msg.role,
          content: msg.content ? msg.content.substring(0, 150) + (msg.content.length > 150 ? '...' : '') : '',
          hasToolCalls: !!(msg.tool_calls && msg.tool_calls.length > 0),
          toolCallCount: msg.tool_calls?.length || 0,
        }));

        const inputForLog = {
          messageCount: messages.length,
          recentMessages,
          toolCount: tools.length,
          toolNames: tools.map(t => t.name),
          toolChoice,
          hasOutputSchema: !!outputSchema,
        };

        const callStartTime = Date.now();
        const modelResponse = await modelNode.chat(
          messages,
          chatOptions.tools,
          chatOptions.toolChoice,
          chatOptions.responseFormat
        );
        const callDuration = Date.now() - callStartTime;

        // Log model call using simplified API
        const modelOutput = {
          hasContent: !!modelResponse.content,
          content: modelResponse.content ? modelResponse.content.substring(0, 300) + (modelResponse.content.length > 300 ? '...' : '') : '',
          hasToolCalls: !!(modelResponse.toolCalls && modelResponse.toolCalls.length > 0),
          toolCalls: modelResponse.toolCalls?.map(tc => ({
            name: tc.name,
            arguments: tc.arguments,
          })) || [],
          finishReason: modelResponse.finishReason,
        };

        this.logCall('Model', inputForLog, modelOutput, callDuration);

        this._emitNodeEvent('node-completed', modelNode, { nodeName: 'Model' });

        return modelResponse;
      } catch (error) {
        const errorInfo = AgentErrorHandler.handleModelError(error);
        const duration = Date.now() - startTime;

        // Check if error is recoverable and we have retries left
        if (AgentErrorHandler.isRecoverable(errorInfo) && retryCount < maxRetries) {
          retryCount++;
          const delay = AgentErrorHandler.getRetryDelay(errorInfo, retryCount);

          this.logger?.warn('[AI Agent] Model call failed, retrying', {
            error: errorInfo.message,
            retryCount,
            delayMs: delay,
          });

          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }

        // Log model call error
        this.logCall('Model', {
          messageCount: stateManager.getMessages().length,
          toolCount: tools.length,
        }, null, duration, { error: errorInfo.message });

        // Error is not recoverable or out of retries
        this._emitNodeEvent('node-failed', modelNode, {
          nodeName: 'Model',
          error: {
            message: errorInfo.message,
            type: errorInfo.type,
            recoverable: errorInfo.recoverable,
          },
        });

        this.logger?.error('[AI Agent] Model call failed', errorInfo);
        throw new Error(errorInfo.message);
      }
    }
  },

  /**
   * Execute the agent loop
   * @private
   * @param {Object} params - Agent loop parameters
   * @returns {Promise<Object>} Agent response with metadata
   */
  _executeAgentLoop: async function({
    modelNode,
    memoryNode,
    toolNodes,
    systemPrompt,
    userMessage,
    maxIterations,
    toolChoice,
    sessionId,
    outputSchema,
    schemaName,
    schemaDescription,
  }) {
    // Initialize agent state
    const stateManager = new AgentStateManager(sessionId, maxIterations);
    const toolTracker = new ToolCallTracker();

    try {
      // Step 1: Clear memory if requested (before loading history)
      if (memoryNode && sessionId) {
        const shouldClearMemory = memoryNode.getNodeParameter?.('clearMemory');
        if (shouldClearMemory) {
          this.logger?.info('[AI Agent] Clearing memory for session', { sessionId });
          try {
            await memoryNode.clear(sessionId);
            this.logger?.info('[AI Agent] Memory cleared successfully', { sessionId });
          } catch (error) {
            this.logger?.warn('[AI Agent] Failed to clear memory', {
              sessionId,
              error: error.message,
            });
          }
        }
      }

      // Step 2: Load conversation history from Memory node if present
      if (memoryNode && sessionId) {
        const memoryStartTime = Date.now();
        try {
          this._emitNodeEvent('node-started', memoryNode, { nodeName: 'Memory' });

          const history = await memoryNode.getMessages(sessionId);
          const memoryDuration = Date.now() - memoryStartTime;

          this._emitNodeEvent('node-completed', memoryNode, { nodeName: 'Memory' });

          // Prepare message preview for logging
          const messagePreview = history && history.length > 0
            ? history.slice(0, 5).map(msg => ({
                role: msg.role,
                content: msg.content ? msg.content.substring(0, 100) + (msg.content.length > 100 ? '...' : '') : '',
                timestamp: msg.timestamp,
              }))
            : [];

          // Log memory load using simplified API
          const memoryOutput = {
            messageCount: history?.length || 0,
            hasHistory: !!(history && history.length > 0),
            messages: messagePreview,
            moreMessages: history && history.length > 5 ? history.length - 5 : 0,
          };

          this.logCall('Memory (Load)',
            { sessionId, operation: 'getMessages' },
            memoryOutput,
            memoryDuration
          );

          if (history && history.length > 0) {
            const filteredHistory = this._filterMessagesForStorage(history);

            if (filteredHistory.length !== history.length) {
              this.logger?.debug('[AI Agent] Filtered tool messages from history', {
                originalCount: history.length,
                filteredCount: filteredHistory.length,
              });
            }

            stateManager.setMessages(filteredHistory);
            this.logger?.info('[AI Agent] Loaded conversation history', {
              messageCount: filteredHistory.length,
              sessionId,
            });
          }
        } catch (error) {
          const memoryDuration = Date.now() - memoryStartTime;

          this._emitNodeEvent('node-failed', memoryNode, {
            nodeName: 'Memory',
            error: { message: error.message },
          });

          // Log memory error
          this.logCall('Memory (Load)',
            { sessionId, operation: 'getMessages' },
            null,
            memoryDuration,
            { error: error.message }
          );

          const errorInfo = AgentErrorHandler.handleMemoryError(error);
          this.logger?.warn('[AI Agent] Memory load failed', errorInfo);
        }
      }

      // Step 2: Add system prompt if first message
      const messages = stateManager.getMessages();
      if (messages.length === 0 && systemPrompt) {
        stateManager.addMessage({
          role: 'system',
          content: systemPrompt,
          timestamp: Date.now(),
        });
      }

      // Step 3: Add user message
      stateManager.addMessage({
        role: 'user',
        content: userMessage,
        timestamp: Date.now(),
      });

      this.logger?.info('[AI Agent] Starting agent loop', {
        maxIterations,
        toolChoice,
        toolCount: toolNodes.length,
      });

      // Step 4: Main agent loop
      while (!stateManager.hasReachedMaxIterations()) {
        const iteration = stateManager.incrementIteration();

        // Get available tools - only if toolChoice is not 'none'
        const tools = toolChoice === 'none' ? [] : toolNodes.map(toolNode => toolNode.getDefinition());

        // Call model with retry logic
        let modelResponse;
        try {
          modelResponse = await this._callModelWithRetry(
            modelNode,
            stateManager,
            tools,
            toolChoice,
            outputSchema,
            schemaName,
            schemaDescription
          );
        } catch (error) {
          throw error; // Re-throw to be handled by outer try-catch
        }

        // Log model response
        this.logger?.debug('[AI Agent] Model response received', {
          hasContent: !!modelResponse.content,
          hasToolCalls: !!(modelResponse.toolCalls && modelResponse.toolCalls.length > 0),
          toolCallCount: modelResponse.toolCalls?.length || 0,
        });

        // Add assistant message to history
        // If there are tool calls, we need to include them in the message for OpenAI format
        if (modelResponse.toolCalls && modelResponse.toolCalls.length > 0) {
          stateManager.addMessage({
            role: 'assistant',
            content: modelResponse.content || null,
            tool_calls: modelResponse.toolCalls.map(tc => ({
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.arguments),
              },
            })),
            timestamp: Date.now(),
          });
        } else if (modelResponse.content) {
          stateManager.addMessage({
            role: 'assistant',
            content: modelResponse.content,
            timestamp: Date.now(),
          });
        }

        // Check if model wants to use tools
        if (modelResponse.toolCalls && modelResponse.toolCalls.length > 0) {
          this.logger?.info('[AI Agent] Executing tool calls', {
            toolCallCount: modelResponse.toolCalls.length,
            tools: modelResponse.toolCalls.map(tc => tc.name),
          });

          // Execute each tool call
          for (const toolCall of modelResponse.toolCalls) {
            // Ensure tool call has an ID
            const toolCallId = toolCall.id || `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            toolCall.id = toolCallId;

            const trackingId = toolTracker.startTracking(toolCall.name, toolCall.arguments);

            try {
              // Execute tool and capture result
              const toolResult = await this._executeToolCall(
                toolCall,
                toolNodes,
                stateManager
              );

              // Check if tool requires human input (return question and end execution)
              if (toolResult.requiresHumanInput && toolResult._pauseExecution) {
                this.logger?.info('[AI Agent] Tool requires human input - returning question to user', {
                  toolName: toolCall.name,
                  question: toolResult.originalQuestion,
                });

                // Add assistant message with the question to conversation
                stateManager.addMessage({
                  role: 'assistant',
                  content: toolResult.question,
                  timestamp: Date.now(),
                  requiresHumanInput: true,
                });

                // Save conversation to memory if available
                if (memoryNode && sessionId) {
                  try {
                    const messages = stateManager.getMessages();
                    const messagesToSave = this._filterMessagesForStorage(messages);

                    for (const message of messagesToSave) {
                      await memoryNode.addMessage(sessionId, message);
                    }

                    this.logger?.info('[AI Agent] Saved conversation with pending question to memory', {
                      messageCount: messagesToSave.length,
                      sessionId,
                    });
                  } catch (error) {
                    this.logger?.warn('[AI Agent] Failed to save to memory', {
                      error: error.message,
                    });
                  }
                }

                // Mark as waiting for human input
                stateManager.markCompleted();

                // Return the question to the user
                // The next user message will be treated as the response
                return {
                  response: toolResult.question,
                  waitingForHumanInput: true,
                  metadata: {
                    ...stateManager.getMetadata(),
                    toolCalls: toolTracker.getRecords(),
                    status: 'waiting_for_human_input',
                    pendingToolCall: {
                      toolName: toolCall.name,
                      toolCallId: toolCall.id,
                      question: toolResult.originalQuestion,
                    },
                  },
                };
              }

              // Complete tracking
              toolTracker.completeTracking(trackingId, toolResult);

              // Add tool result to message history
              stateManager.addMessage({
                role: 'tool',
                content: JSON.stringify(toolResult),
                timestamp: Date.now(),
                toolCallId: toolCall.id,
              });

              this.logger?.debug('[AI Agent] Tool execution completed', {
                toolName: toolCall.name,
                success: toolResult.success,
              });
            } catch (error) {
              // Handle tool execution error
              const toolResult = AgentErrorHandler.handleToolError(toolCall.name, error);
              toolTracker.completeTracking(trackingId, toolResult);

              // Add error result to message history so model can handle it
              stateManager.addMessage({
                role: 'tool',
                content: JSON.stringify(toolResult),
                timestamp: Date.now(),
                toolCallId: toolCall.id,
              });

              this.logger?.warn('[AI Agent] Tool execution failed', {
                toolName: toolCall.name,
                error: error.message,
              });
            }
          }

          // Continue loop to send tool results back to model
          continue;
        }

        // No tool calls - we have final answer
        this.logger?.info('[AI Agent] Agent loop completed', {
          iterations: iteration,
          finishReason: modelResponse.finishReason,
        });

        stateManager.markCompleted();

        // Step 5: Save conversation to Memory node if present
        if (memoryNode && sessionId) {
          const memorySaveStartTime = Date.now();
          try {
            this._emitNodeEvent('node-started', memoryNode, { nodeName: 'Memory' });

            const messages = stateManager.getMessages();
            const messagesToSave = this._filterMessagesForStorage(messages);

            for (const message of messagesToSave) {
              await memoryNode.addMessage(sessionId, message);
            }

            const memorySaveDuration = Date.now() - memorySaveStartTime;

            this.logger?.info('[AI Agent] Saved conversation to memory', {
              totalMessages: messages.length,
              savedMessages: messagesToSave.length,
              sessionId,
            });

            // Prepare message preview for logging
            const saveMessagePreview = messagesToSave.slice(0, 5).map(msg => ({
              role: msg.role,
              content: msg.content ? msg.content.substring(0, 100) + (msg.content.length > 100 ? '...' : '') : '',
              timestamp: msg.timestamp,
            }));

            // Log memory save using simplified API
            const memorySaveInput = {
              sessionId,
              operation: 'addMessage',
              messageCount: messagesToSave.length,
              messages: saveMessagePreview,
              moreMessages: messagesToSave.length > 5 ? messagesToSave.length - 5 : 0,
            };

            const memorySaveOutput = {
              saved: true,
              messageCount: messagesToSave.length,
            };

            this.logCall('Memory (Save)', memorySaveInput, memorySaveOutput, memorySaveDuration);

            this._emitNodeEvent('node-completed', memoryNode, { nodeName: 'Memory' });
          } catch (error) {
            const memorySaveDuration = Date.now() - memorySaveStartTime;

            this._emitNodeEvent('node-failed', memoryNode, {
              nodeName: 'Memory',
              error: { message: error.message },
            });

            // Log memory save error
            this.logCall('Memory (Save)',
              { sessionId, operation: 'addMessage' },
              null,
              memorySaveDuration,
              { error: error.message }
            );

            const errorInfo = AgentErrorHandler.handleMemoryError(error);
            this.logger?.warn('[AI Agent] Memory save failed', errorInfo);
          }
        }

        // Parse structured data if schema was provided
        let structuredData = null;
        if (outputSchema && modelResponse.content) {
          try {
            structuredData = JSON.parse(modelResponse.content);
            this.logger?.debug('[AI Agent] Parsed structured output', {
              hasStructuredData: !!structuredData,
            });
          } catch (error) {
            this.logger?.warn('[AI Agent] Failed to parse structured output', {
              error: error.message,
            });
          }
        }

        // Return final response
        return {
          response: modelResponse.content,
          structuredData,
          metadata: {
            ...stateManager.getMetadata(),
            toolCalls: toolTracker.getRecords(),
            totalTokens: modelResponse.usage?.totalTokens || 0,
            finishReason: modelResponse.finishReason,
          },
        };
      }

      // Max iterations reached
      stateManager.markMaxIterations();
      const errorInfo = AgentErrorHandler.handleMaxIterations(maxIterations);

      this.logger?.warn('[AI Agent] Max iterations reached', {
        maxIterations,
        toolsUsed: stateManager.getToolsUsed(),
      });

      throw new Error(errorInfo.message);
    } catch (error) {
      stateManager.markFailed();
      throw error;
    }
  },
};
