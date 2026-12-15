/**
 * AI Agent Node
 *
 * The orchestrator node that manages the agent execution loop.
 * Coordinates between Model, Memory, and Tool nodes to create intelligent agents.
 *
 * Features:
 * - Agent loop execution (reason → act → observe)
 * - Model, Memory, and Tool node discovery
 * - Tool execution routing
 * - Conversation memory management
 * - Max iterations enforcement
 * - Multiple output formats (text, json, structured, full)
 * - Structured JSON output with schema validation
 * - Comprehensive error handling
 * - Execution metadata tracking
 *
 * Architecture:
 * - Main input: Receives trigger data or user messages
 * - Model connection: Required - provides AI reasoning
 * - Memory connection: Optional - manages conversation history
 * - Tool connections: Optional - extends agent capabilities
 * - Main output: Returns agent response with optional metadata
 */
const { AgentErrorHandler } = require('../utils/agentLoopUtilities');

const AIAgentNode = {
  displayName: 'AI Agent',
  name: 'ai-agent',
  group: ['ai', 'agent'],
  version: 2,
  description: 'AI Agent orchestrator that coordinates model, memory, and tools',
  style: { width: '140px' },  // Custom styles for AI Agent
  ai: {
    description: "An autonomous agent that can reason, plan, and execute tasks using connected tools. Connect a Model (required) and Tools (optional). Best for complex tasks requiring multi-step reasoning.",
    useCases: [
      "Complex workflow automation requiring decision making",
      "Research assistance with web browsing capabilities",
      "Data analysis with dynamic query generation",
      "Customer support with access to knowledge bases"
    ],
    tags: ["agent", "autonomous", "reasoning", "tools", "planning"],
    complexityScore: 8,
    recommendations: {
      inputs: {
        modelService: ["openai", "anthropic"],
        memoryService: ["redis-memory", "postgres-memory"],
        toolService: ["google-search", "calculator", "http-request"]
      }
    }
  },
  icon: 'lucide:bot',
  color: '#9B59B6',
  defaults: {
    name: 'AI Agent',
    systemPrompt: 'You are a helpful AI assistant.',
    userMessage: '',
    maxIterations: 10,
  },
  inputs: ['main', 'modelService', 'memoryService', 'toolService'],
  outputs: ['main'],
  inputsConfig: {
    main: { position: 'left' },
    modelService: { position: 'bottom', displayName: 'Model', required: true },
    memoryService: { position: 'bottom', displayName: 'Memory', required: false },
    toolService: { position: 'bottom', displayName: 'Tools', required: false, multiple: true },
  },
  ...require("../properties/AIAgent"),

  /**
   * Emit a node event for real-time UI updates
   * @private
   * @param {string} eventType - Event type (node-started, node-completed, node-failed)
   * @param {Object} nodeConfig - Node configuration with _serviceNodeId
   * @param {Object} additionalData - Additional event data
   */
  _emitNodeEvent: function(eventType, nodeConfig, additionalData = {}) {
    if (!global.realtimeExecutionEngine || !nodeConfig._serviceNodeId) {
      return;
    }

    const eventData = {
      executionId: this._executionId,
      nodeId: nodeConfig._serviceNodeId,
      nodeName: additionalData.nodeName || nodeConfig.displayName || nodeConfig.type,
      identifier: nodeConfig.type,
      timestamp: new Date(),
      ...additionalData,
    };

    this.logger?.debug(`[AI Agent] Emitting ${eventType} event`, {
      nodeId: nodeConfig._serviceNodeId,
      eventType,
    });

    global.realtimeExecutionEngine.emit(eventType, eventData);
  },
  ...require("../operations/AIAgentConnections"),

  /**
   * Filter messages for storage (remove tool-related messages)
   * @private
   * @param {Array} messages - Messages to filter
   * @returns {Array} Filtered messages
   */
  _filterMessagesForStorage: function(messages) {
    return messages.filter(msg => {
      // Remove tool response messages
      if (msg.role === 'tool') return false;
      // Remove assistant messages with tool_calls (incomplete without responses)
      if (msg.role === 'assistant' && msg.tool_calls?.length > 0) return false;
      return true;
    });
  },
  ...require("../operations/AIAgentOutput"),
  ...require("../operations/AIAgentTasks"),
  ...require("../operations/AIAgentLoop"),

  /**
   * Execute the AI Agent
   * Main entry point for agent execution
   */
  execute: async function (inputData) {
    const startTime = Date.now();

    // Store execution ID for service node event emission
    // The execution ID is available in the logger context
    this._executionId = this.logger?.executionId || 'unknown';

    // userId is available in the execution context (added by SecureExecutionService)
    // No need to set it here, just use this.userId when needed

    this.logger?.debug('[AI Agent] Execute called', {
      hasModel: !!inputData.modelService,
      hasMemory: !!inputData.memoryService,
      hasTools: !!inputData.toolService,
    });

    try {
      // Get parameters - getNodeParameter automatically resolves expressions like {{json.field}}
      const systemPrompt = await this.getNodeParameter('systemPrompt');
      const userMessage = await this.getNodeParameter('userMessage');
      const maxIterations = await this.getNodeParameter('maxIterations');
      const options = (await this.getNodeParameter('options')) || {};

      // Validate required parameters
      if (!userMessage) {
        throw new Error('User message is required');
      }

      // Validate maxIterations
      if (maxIterations < 1 || maxIterations > 50) {
        throw new Error('Max iterations must be between 1 and 50');
      }

      // Get options
      const toolChoice = options.toolChoice || 'auto';
      const outputFormat = options.outputFormat || 'text';
      // Use 'default' only if sessionId is empty/undefined/null
      const sessionId = (options.sessionId && options.sessionId.trim()) || 'default';
      const timeout = options.timeout || 300000;

      // Validate timeout
      if (timeout < 1000 || timeout > 600000) {
        throw new Error('Timeout must be between 1000ms (1s) and 600000ms (10min)');
      }

      // Get structured output options if format is 'structured'
      let outputSchema = null;
      let schemaName = null;
      let schemaDescription = null;

      if (outputFormat === 'structured') {
        const rawSchema = options.outputSchema;
        schemaName = options.schemaName || 'response';
        schemaDescription = options.schemaDescription || 'Structured response from the agent';

        // Parse and validate the schema
        if (rawSchema) {
          try {
            outputSchema = typeof rawSchema === 'string' ? JSON.parse(rawSchema) : rawSchema;

            // Basic schema validation
            if (!outputSchema.type || outputSchema.type !== 'object') {
              throw new Error('Schema must be an object type');
            }

            this.logger?.info('[AI Agent] Parsed output schema', {
              schemaName,
              hasProperties: !!outputSchema.properties,
              propertyCount: outputSchema.properties ? Object.keys(outputSchema.properties).length : 0,
            });
          } catch (error) {
            throw new Error(`Invalid output schema: ${error.message}. Please provide a valid JSON Schema.`);
          }
        } else {
          throw new Error('Output schema is required when using "Structured JSON" output format');
        }
      }

      this.logger?.info('[AI Agent] Starting execution', {
        userMessage: userMessage.substring(0, 100),
        maxIterations,
        toolChoice,
        outputFormat,
        sessionId,
      });

      // Discover connected nodes with error handling
      let modelNode, memoryNode, toolNodes;

      try {
        modelNode = await this._discoverModelNode();
      } catch (error) {
        throw new Error(`Node discovery failed: ${error.message}`);
      }

      try {
        memoryNode = await this._discoverMemoryNode();
      } catch (error) {
        // Memory is optional - log warning but continue
        this.logger?.warn('[AI Agent] Memory node discovery failed', {
          error: error.message,
        });
        memoryNode = null;
      }

      try {
        toolNodes = await this._discoverToolNodes();
      } catch (error) {
        // Tools are optional - log warning but continue
        this.logger?.warn('[AI Agent] Tool node discovery failed', {
          error: error.message,
        });
        toolNodes = [];
      }

      // Execute agent loop with timeout
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          const errorInfo = AgentErrorHandler.handleTimeout(timeout);
          reject(new Error(errorInfo.message));
        }, timeout);
      });

      const agentPromise = this._executeAgentLoop({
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
      });

      const result = await Promise.race([agentPromise, timeoutPromise]);

      // Format output based on outputFormat option
      const formattedOutput = this._formatOutput(result, outputFormat);

      const duration = Date.now() - startTime;
      this.logger?.info('[AI Agent] Execution completed successfully', {
        iterations: result.metadata.iterations,
        toolsUsed: result.metadata.toolsUsed,
        duration,
      });

      return [{ main: [{ json: formattedOutput }] }];
    } catch (error) {
      const duration = Date.now() - startTime;

      this.logger?.error('[AI Agent] Execution failed', {
        error: error.message,
        duration,
      });

      // Return user-friendly error message
      const errorMessage = error.message || 'Unknown error occurred';

      // Check if this is a known error type
      if (errorMessage.includes('Max iterations')) {
        throw new Error(`Agent execution failed: ${errorMessage}. Try increasing the max iterations or simplifying the task.`);
      } else if (errorMessage.includes('timeout')) {
        throw new Error(`Agent execution failed: ${errorMessage}. Try increasing the timeout or simplifying the task.`);
      } else if (errorMessage.includes('authentication') || errorMessage.includes('credentials')) {
        throw new Error(`Agent execution failed: ${errorMessage}. Please check your API credentials.`);
      } else if (errorMessage.includes('rate limit')) {
        throw new Error(`Agent execution failed: ${errorMessage}. Please wait and try again.`);
      } else if (errorMessage.includes('Model node')) {
        throw new Error(`Agent execution failed: ${errorMessage}. Please connect a Model node (OpenAI or Anthropic) to the AI Agent.`);
      } else {
        throw new Error(`Agent execution failed: ${errorMessage}`);
      }
    }
  },
};

module.exports = AIAgentNode;
