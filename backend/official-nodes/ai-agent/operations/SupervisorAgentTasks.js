const { AgentErrorHandler } = require('../utils/agentLoopUtilities');

module.exports = {

  /**
   * Build the delegation tools for the supervisor
   * Each connected agent becomes a "tool" the supervisor can call
   * @private
   * @param {Array} agentNodes - Connected agent nodes
   * @returns {Array} Tool definitions for delegation
   */
  _buildDelegationTools: function(agentNodes) {
    const tools = [];

    for (const agent of agentNodes) {
      const agentConfig = agent._config || {};
      // Get agent name - strip expression prefix if present
      let agentName = agentConfig.name || agent.displayName || 'Worker Agent';
      if (typeof agentName === 'string' && agentName.startsWith('=')) {
        // This is an unresolved expression, use a fallback
        agentName = agentConfig.specialty || agent.displayName || 'Worker Agent';
      }

      // Get description - prefer specialty over system prompt
      let agentDescription = agentConfig.specialty || agentConfig.description;
      if (!agentDescription && agentConfig.systemPrompt) {
        // Use first 200 chars of system prompt, but strip expression prefix
        let prompt = agentConfig.systemPrompt;
        if (typeof prompt === 'string' && prompt.startsWith('=')) {
          prompt = prompt.substring(1).trim();
        }
        agentDescription = prompt.substring(0, 200);
      }
      agentDescription = agentDescription || 'A worker agent';

      tools.push({
        name: `delegate_to_${this._sanitizeToolName(agentName)}`,
        description: `Delegate a task to ${agentName}. ${agentDescription}`,
        parameters: {
          type: 'object',
          properties: {
            task: {
              type: 'string',
              description: 'The specific task or question to delegate to this agent',
            },
            context: {
              type: 'string',
              description: 'Additional context or background information for the agent (optional)',
            },
            expectedOutput: {
              type: 'string',
              description: 'Description of what kind of response you expect (optional)',
            },
          },
          required: ['task'],
        },
        _agentRef: agent,
        _agentName: agentName,
      });
    }

    // Add a "final_answer" tool for when supervisor is done
    tools.push({
      name: 'final_answer',
      description: 'Provide the final synthesized answer to the user. Use this when you have gathered enough information from worker agents.',
      parameters: {
        type: 'object',
        properties: {
          answer: {
            type: 'string',
            description: 'The final comprehensive answer to the user',
          },
          summary: {
            type: 'string',
            description: 'Brief summary of what was accomplished (optional)',
          },
        },
        required: ['answer'],
      },
      _isFinalAnswer: true,
    });

    return tools;
  },

  /**
   * Execute a delegation to a worker agent
   * @private
   * @param {Object} tool - The delegation tool
   * @param {Object} args - Delegation arguments
   * @param {Object} stateManager - Supervisor state manager
   * @param {Object} sharedContext - Shared context for agents
   * @returns {Promise<Object>} Agent result
   */
  _executeDelegation: async function(tool, args, stateManager, sharedContext) {
    const startTime = Date.now();
    const agent = tool._agentRef;
    const agentName = tool._agentName;

    // Check delegation limit
    if (stateManager.hasReachedMaxDelegations()) {
      return {
        success: false,
        error: `Maximum delegations (${stateManager.maxDelegations}) reached`,
      };
    }

    const delegationId = stateManager.recordDelegation(
      agent._serviceNodeId || 'unknown',
      agentName,
      args.task
    );

    // Emit node-started for the worker agent
    this._emitNodeEvent('node-started', agent, { nodeName: agentName });

    this.logger?.info('[Supervisor] Delegating to agent', {
      agentName,
      task: args.task.substring(0, 100),
      delegationId,
    });

    try {
      // Build the message for the worker agent
      let workerMessage = args.task;

      if (args.context) {
        workerMessage = `Context: ${args.context}\n\nTask: ${args.task}`;
      }

      if (args.expectedOutput) {
        workerMessage += `\n\nExpected output: ${args.expectedOutput}`;
      }

      // Add shared context if enabled
      if (sharedContext && sharedContext.previousResults?.length > 0) {
        const relevantResults = sharedContext.previousResults
          .slice(-3)
          .filter(r => r.result != null)
          .map(r => `[${r.agentName}]: ${String(r.result).substring(0, 200)}`)
          .join('\n');
        if (relevantResults) {
          workerMessage += `\n\nPrevious findings from other agents:\n${relevantResults}`;
        }
      }

      // Execute the worker agent
      // The agent node should have an execute method we can call
      const agentResult = await this._executeWorkerAgent(agent, workerMessage, sharedContext, this._supervisorModel);

      const duration = Date.now() - startTime;

      stateManager.completeDelegation(delegationId, {
        success: true,
        response: agentResult.response,
        agentName,
        duration,
      });

      // Emit node-completed for the worker agent
      this._emitNodeEvent('node-completed', agent, { nodeName: agentName });

      // Log agent delegation for frontend Logs tab
      if (this.logCall) {
        this.logCall(`Agent: ${agentName}`, {
          task: args.task.substring(0, 200),
          context: args.context?.substring(0, 100),
        }, {
          response: agentResult.response?.substring(0, 500),
          success: true,
        }, duration, { type: 'service-call' });
      }

      this.logger?.info('[Supervisor] Delegation completed', {
        agentName,
        duration,
        responseLength: agentResult.response?.length || 0,
      });

      return {
        success: true,
        agentName,
        response: agentResult.response,
        metadata: agentResult.metadata,
      };
    } catch (error) {
      const duration = Date.now() - startTime;

      // Emit node-failed for the worker agent
      this._emitNodeEvent('node-failed', agent, {
        nodeName: agentName,
        error: { message: error.message },
      });

      // Log failed delegation for frontend Logs tab
      if (this.logCall) {
        this.logCall(`Agent: ${agentName}`, {
          task: args.task.substring(0, 200),
        }, null, duration, { error: error.message, type: 'service-call' });
      }

      stateManager.completeDelegation(delegationId, {
        success: false,
        error: error.message,
        agentName,
        duration,
      });

      this.logger?.error('[Supervisor] Delegation failed', {
        agentName,
        error: error.message,
        duration,
      });

      return {
        success: false,
        agentName,
        error: `Agent ${agentName} failed: ${error.message}`,
      };
    }
  },

  /**
   * Execute a worker agent with the given message
   * @private
   * @param {Object} agent - The agent node (Worker Agent)
   * @param {string} message - Message to send to the agent
   * @param {Object} sharedContext - Shared context from other agents
   * @param {Object} supervisorModel - Supervisor's model node (fallback for workers)
   * @returns {Promise<Object>} Agent response
   */
  _executeWorkerAgent: async function(agent, message, sharedContext = {}, supervisorModel = null) {
    // Check if this is a Worker Agent with executeTask method
    if (agent.executeTask && typeof agent.executeTask === 'function') {
      this.logger?.debug('[Supervisor] Calling Worker Agent executeTask');

      // Pass supervisor's model as fallback if worker doesn't have its own
      return await agent.executeTask(message, {
        sharedContext,
        sessionId: `supervisor_${this._executionId}_${Date.now()}`,
        fallbackModel: supervisorModel,
      });
    }

    // Fallback: Use supervisor's model directly
    this.logger?.warn('[Supervisor] Agent does not have executeTask method, using supervisor model');

    if (!supervisorModel) {
      throw new Error('No model available for worker agent execution');
    }

    const agentConfig = agent._config || {};

    // Build messages
    const messages = [];

    if (agentConfig.systemPrompt) {
      messages.push({ role: 'system', content: agentConfig.systemPrompt });
    }

    messages.push({ role: 'user', content: message });

    // Execute with supervisor's model
    const response = await supervisorModel.chat(messages, [], undefined);

    return {
      success: true,
      response: response.content,
      agentName: agentConfig.name || 'Agent',
      metadata: { iterations: 1, usedSupervisorModel: true },
    };
  },

  /**
   * Execute broadcast strategy - send to all agents
   * @private
   */
  _executeBroadcast: async function(agentNodes, message, stateManager, options) {
    const results = [];
    const sharedContext = { previousResults: [] };

    // Build delegation tools
    const tools = this._buildDelegationTools(agentNodes);
    const delegationTools = tools.filter(t => !t._isFinalAnswer);

    if (options.parallelExecution) {
      // Execute all agents in parallel
      const promises = delegationTools.map(tool =>
        this._executeDelegation(tool, { task: message }, stateManager, sharedContext)
      );

      const parallelResults = await Promise.allSettled(promises);

      for (const result of parallelResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
          if (result.value.success) {
            sharedContext.previousResults.push({
              agentName: result.value.agentName,
              result: result.value.response,
            });
          }
        } else {
          results.push({
            success: false,
            error: result.reason?.message || 'Unknown error',
          });
        }
      }
    } else {
      // Execute sequentially
      for (const tool of delegationTools) {
        const result = await this._executeDelegation(tool, { task: message }, stateManager, sharedContext);
        results.push(result);

        if (result.success) {
          sharedContext.previousResults.push({
            agentName: result.agentName,
            result: result.response,
          });
        }
      }
    }

    return results;
  },

  /**
   * Execute sequential strategy - chain agents
   * @private
   */
  _executeSequential: async function(agentNodes, message, stateManager, options) {
    const results = [];
    let currentMessage = message;

    const tools = this._buildDelegationTools(agentNodes);
    const delegationTools = tools.filter(t => !t._isFinalAnswer);

    for (const tool of delegationTools) {
      const result = await this._executeDelegation(
        tool,
        {
          task: currentMessage,
          context: results.length > 0
            ? `Previous agent output: ${results[results.length - 1].response}`
            : undefined,
        },
        stateManager,
        { previousResults: results.map(r => ({ agentName: r.agentName, result: r.response })) }
      );

      results.push(result);

      if (result.success) {
        // Next agent receives previous agent's output
        currentMessage = `Based on this input: "${result.response}"\n\nContinue the task: ${message}`;
      }
    }

    return results;
  },


  /**
   * Execute auto strategy - supervisor decides
   * @private
   */
  _executeAuto: async function(modelNode, agentNodes, message, stateManager, toolTracker, options) {
    const tools = this._buildDelegationTools(agentNodes);
    const sharedContext = { previousResults: [] };

    // Build supervisor prompt
    const systemPrompt = this._buildSupervisorPrompt(
      await this.getNodeParameter('systemPrompt') || '',
      agentNodes
    );

    // Initialize messages - load from memory if available
    const messages = [
      { role: 'system', content: systemPrompt },
    ];

    // Load conversation history from memory
    if (this._memoryNode && stateManager.sessionId) {
      try {
        const history = await this._memoryNode.getMessages(stateManager.sessionId);
        if (history && history.length > 0) {
          messages.push(...history);
          this.logger?.info('[Supervisor] Loaded conversation history', {
            messageCount: history.length,
          });
        }
      } catch (error) {
        const memoryError = AgentErrorHandler.handleMemoryError(error);
        this.logger?.warn('[Supervisor] Failed to load memory', {
          error: memoryError.message,
        });
        // Continue without history
      }
    }

    // Add current user message
    messages.push({ role: 'user', content: message });

    let iteration = 0;
    const maxIterations = stateManager.maxIterations;

    while (iteration < maxIterations) {
      iteration++;
      stateManager.incrementIteration();

      this.logger?.info('[Supervisor] Iteration', { iteration, maxIterations });

      // Call model with delegation tools
      const toolDefinitions = tools.map(t => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      }));

      // Emit node-started for the model
      this._emitNodeEvent('node-started', modelNode, { nodeName: 'Model' });

      const modelCallStart = Date.now();
      let response;
      let retryAttempt = 0;
      const maxRetries = 3;

      // Retry logic for model calls
      while (retryAttempt < maxRetries) {
        try {
          response = await modelNode.chat(messages, toolDefinitions, 'auto');
          break; // Success - exit retry loop
        } catch (error) {
          const errorInfo = AgentErrorHandler.handleModelError(error);

          // Check if error is recoverable and we have retries left
          if (errorInfo.recoverable && retryAttempt < maxRetries - 1) {
            retryAttempt++;
            const delay = AgentErrorHandler.getRetryDelay(errorInfo, retryAttempt);

            this.logger?.warn('[Supervisor] Model call failed, retrying', {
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
          toolCount: toolDefinitions.length,
        }, {
          hasToolCalls: !!(response.toolCalls && response.toolCalls.length > 0),
          contentLength: response.content?.length || 0,
        }, modelCallDuration);
      }

      // Check for final answer
      if (!response.toolCalls || response.toolCalls.length === 0) {
        // Model gave direct response without using tools
        // Mark state as completed
        stateManager.markCompleted();

        // Save conversation to memory
        if (this._memoryNode && stateManager.sessionId) {
          try {
            await this._memoryNode.addMessage(stateManager.sessionId, {
              role: 'user',
              content: message,
            });
            await this._memoryNode.addMessage(stateManager.sessionId, {
              role: 'assistant',
              content: response.content,
            });
            this.logger?.info('[Supervisor] Saved conversation to memory');
          } catch (error) {
            const memoryError = AgentErrorHandler.handleMemoryError(error);
            this.logger?.warn('[Supervisor] Failed to save to memory', {
              error: memoryError.message,
            });
          }
        }

        return {
          response: response.content,
          delegations: stateManager.getDelegationMetadata(),
          iterations: iteration,
        };
      }

      // Process tool calls
      for (const toolCall of response.toolCalls) {
        const tool = tools.find(t => t.name === toolCall.name);

        // Ensure we have a tool_call_id (generate one if missing)
        const toolCallId = toolCall.id || `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        if (!tool) {
          messages.push({
            role: 'assistant',
            content: null,
            tool_calls: [{
              id: toolCallId,
              type: 'function',
              function: { name: toolCall.name, arguments: JSON.stringify(toolCall.arguments) },
            }],
          });
          messages.push({
            role: 'tool',
            content: JSON.stringify({ error: `Unknown tool: ${toolCall.name}` }),
            tool_call_id: toolCallId,
          });
          continue;
        }

        // Check if this is the final answer tool
        if (tool._isFinalAnswer) {
          // Mark state as completed
          stateManager.markCompleted();

          // Save final conversation to memory
          if (this._memoryNode && stateManager.sessionId) {
            try {
              await this._memoryNode.addMessage(stateManager.sessionId, {
                role: 'user',
                content: message,
              });
              await this._memoryNode.addMessage(stateManager.sessionId, {
                role: 'assistant',
                content: toolCall.arguments.answer,
              });
              this.logger?.info('[Supervisor] Saved conversation to memory');
            } catch (error) {
              const memoryError = AgentErrorHandler.handleMemoryError(error);
              this.logger?.warn('[Supervisor] Failed to save to memory', {
                error: memoryError.message,
              });
            }
          }

          return {
            response: toolCall.arguments.answer,
            summary: toolCall.arguments.summary,
            delegations: stateManager.getDelegationMetadata(),
            iterations: iteration,
          };
        }

        // Track delegation as a "tool call"
        const trackingId = toolTracker.startTracking(tool.name, toolCall.arguments);

        // Execute delegation
        const result = await this._executeDelegation(tool, toolCall.arguments, stateManager, sharedContext);

        // Complete tracking
        toolTracker.completeTracking(trackingId, result);

        // Record tool usage in state
        stateManager.recordToolUsage(tool.name);

        // Add to shared context
        if (result.success) {
          sharedContext.previousResults.push({
            agentName: result.agentName,
            result: result.response,
          });
        }

        // Add tool call and result to messages
        messages.push({
          role: 'assistant',
          content: null,
          tool_calls: [{
            id: toolCallId,
            type: 'function',
            function: { name: toolCall.name, arguments: JSON.stringify(toolCall.arguments) },
          }],
        });

        messages.push({
          role: 'tool',
          content: JSON.stringify(result),
          tool_call_id: toolCallId,
        });
      }
    }

    // Max iterations reached - synthesize from what we have
    stateManager.markMaxIterations();
    const maxIterError = AgentErrorHandler.handleMaxIterations(stateManager.maxIterations);
    this.logger?.warn('[Supervisor] Max iterations reached', {
      iterations: iteration,
      delegations: stateManager.delegationCount,
      stateMetadata: stateManager.getMetadata(),
      toolStats: toolTracker.getSummary(),
    });

    // Save final state to memory
    if (this._memoryNode && stateManager.sessionId) {
      try {
        await this._memoryNode.addMessage(stateManager.sessionId, {
          role: 'assistant',
          content: maxIterError.message,
        });
      } catch (error) {
        const memoryError = AgentErrorHandler.handleMemoryError(error);
        this.logger?.warn('[Supervisor] Failed to save to memory', {
          error: memoryError.message,
        });
      }
    }

    return {
      response: maxIterError.message,
      delegations: stateManager.getDelegationMetadata(),
      iterations: iteration,
      maxIterationsReached: true,
    };
  },

  /**
   * Aggregate results based on aggregation mode
   * @private
   */
  _aggregateResults: async function(modelNode, results, aggregationMode, originalMessage) {
    const successfulResults = results.filter(r => r.success);

    if (successfulResults.length === 0) {
      return {
        response: 'No successful responses from worker agents',
        success: false,
      };
    }

    switch (aggregationMode) {
      case 'concatenate':
        return {
          response: successfulResults
            .map(r => `**${r.agentName}:**\n${r.response}`)
            .join('\n\n---\n\n'),
          success: true,
        };

      case 'best':
        // Use model to pick best response
        const pickBestPrompt = `Given these responses to the question "${originalMessage}", pick the best one and explain why:

${successfulResults.map((r, i) => `Response ${i + 1} (${r.agentName}):\n${r.response}`).join('\n\n')}

Return only the best response content.`;

        const bestResponse = await modelNode.chat([
          { role: 'user', content: pickBestPrompt }
        ], [], undefined);

        return {
          response: bestResponse.content,
          success: true,
        };

      case 'structured':
        return {
          response: JSON.stringify(
            Object.fromEntries(successfulResults.map(r => [r.agentName, r.response])),
            null,
            2
          ),
          success: true,
          structured: true,
        };

      case 'synthesize':
      default:
        // Use model to synthesize responses
        const synthesizePrompt = `You are synthesizing responses from multiple AI agents to answer: "${originalMessage}"

Agent responses:
${successfulResults.map(r => `**${r.agentName}:**\n${r.response}`).join('\n\n')}

Create a comprehensive, unified response that combines the best insights from all agents. Be concise but thorough.`;

        const synthesizedResponse = await modelNode.chat([
          { role: 'user', content: synthesizePrompt }
        ], [], undefined);

        return {
          response: synthesizedResponse.content,
          success: true,
        };
    }
  },
};
