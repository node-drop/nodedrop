const SupervisorStateManager = require('../utils/SupervisorStateManager');
/**
 * Supervisor Agent Node
 *
 * Orchestrates multiple AI agents to accomplish complex tasks.
 * Acts as a "manager" that delegates work to specialized worker agents.
 *
 * Features:
 * - Multi-agent orchestration with supervisor pattern
 * - Dynamic task routing to specialized agents
 * - Parallel and sequential agent execution
 * - Result aggregation from multiple agents
 * - Conversation context sharing between agents
 * - Configurable routing strategies (auto, round-robin, capability-based)
 * - Max delegation depth to prevent infinite loops
 *
 * Architecture:
 * - Main input: Receives trigger data or user messages
 * - Model connection: Required - provides supervisor reasoning
 * - Agent connections: Required - worker agents to delegate to
 * - Memory connection: Optional - shared conversation context
 * - Main output: Returns aggregated response with delegation metadata
 */
const { ToolCallTracker, AgentErrorHandler } = require('../utils/agentLoopUtilities');

const SupervisorAgentNode = {
  displayName: 'AI Supervisor Agent',
  name: 'ai-supervisor-agent',
  group: ['ai', 'agent', 'orchestration'],
  version: 1,
  description: 'Orchestrates multiple AI agents to accomplish complex tasks through delegation',
  style: { width: '160px' },  // Custom styles for Supervisor Agent
  ai: {
    description: "A supervisor agent that coordinates multiple worker agents. Analyzes tasks, delegates to specialists, and aggregates results. Best for complex multi-step tasks requiring different expertise.",
    useCases: [
      "Complex research requiring multiple data sources",
      "Content creation with research, writing, and editing phases",
      "Customer support routing to specialized agents",
      "Data processing pipelines with analysis and reporting",
      "Code review with security, performance, and style checks"
    ],
    tags: ["supervisor", "multi-agent", "orchestration", "delegation", "coordinator", "manager"],
    rules: [
      "MUST connect a model node (openai-model or anthropic-model) to modelService input",
      "MUST connect at least one agent node to agentService input",
      "MAY connect a memory node for shared conversation context",
      "Each connected agent should have a clear specialty/role",
      "Supervisor decides which agent(s) to delegate to based on task"
    ],
    recommendations: {
      connectsAfter: ["chat", "webhook", "manual-trigger", "form-trigger"],
      inputs: {
        modelService: ["openai-model", "anthropic-model"],
        agentService: ["ai-agent"],
        memoryService: ["buffer-memory", "window-memory", "redis-memory"]
      }
    },
    complexityScore: 9
  },
   icon: 'lucide:bot',
  color: '#8E44AD',
  defaults: {
    name: 'Supervisor Agent',
    systemPrompt: '',
    userMessage: '',
    maxIterations: 5,
    maxDelegations: 10,
  },
  inputs: ['main', 'modelService', 'agentService', 'memoryService'],
  outputs: ['main'],
  inputsConfig: {
    main: { position: 'left' },
    modelService: { position: 'bottom', displayName: 'Model', required: true },
    agentService: { position: 'bottom', displayName: 'Agents', required: true, multiple: true },
    memoryService: { position: 'bottom', displayName: 'Memory', required: false },
  },
  ...require("../properties/SupervisorAgent"),

  /**
   * Emit a node event for real-time UI updates
   *
   * IMPORTANT FOR DEEP NESTED NODES:
   * When building nodes that orchestrate other service nodes (like this Supervisor Agent),
   * you MUST emit node events for visual indicators to work in the UI:
   *
   * 1. Every service node (Model, Tool, Agent, etc.) needs _serviceNodeId set when bound
   * 2. Before calling a service: emit 'node-started'
   * 3. After successful call: emit 'node-completed'
   * 4. On error: emit 'node-failed' with error details
   *
   * Without these events, nested service nodes will show no Running/Success/Failed states.
   *
   * Also remember:
   * - Use this.logCall() for frontend Logs tab entries
   * - Ensure _executionId is passed through to nested nodes
   * - Service nodes must have _serviceNodeId from their original nodeId
   * - For worker agents, pass inputData so they can discover their own nested services
   *
   * @private
   * @param {string} eventType - Event type (node-started, node-completed, node-failed)
   * @param {Object} nodeConfig - Node configuration with _serviceNodeId
   * @param {Object} additionalData - Additional event data
   */
  _emitNodeEvent: function(eventType, nodeConfig, additionalData = {}) {
    if (!global.realtimeExecutionEngine || !nodeConfig?._serviceNodeId) {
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

    this.logger?.debug(`[Supervisor] Emitting ${eventType} event`, {
      nodeId: nodeConfig._serviceNodeId,
      eventType,
    });

    global.realtimeExecutionEngine.emit(eventType, eventData);
  },
  ...require("../operations/SupervisorAgentTasks"),

  /**
   * Sanitize agent name for use as tool name
   * @private
   * @param {string} name - Agent name
   * @returns {string} Sanitized name
   */
  _sanitizeToolName: function(name) {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .substring(0, 50);
  },

  /**
   * Build system prompt with agent roster
   * @private
   * @param {string} basePrompt - Base system prompt
   * @param {Array} agentNodes - Connected agent nodes
   * @returns {string} Enhanced system prompt
   */
  _buildSupervisorPrompt: function(basePrompt, agentNodes) {
    const agentRoster = agentNodes.map((agent, index) => {
      const config = agent._config || {};
      const name = config.name || agent.displayName || `Agent ${index + 1}`;
      const specialty = config.systemPrompt?.substring(0, 150) || 'General purpose agent';
      return `- ${name}: ${specialty}`;
    }).join('\n');

    return `${basePrompt}

## Your Team
You have access to the following worker agents:
${agentRoster}

## Delegation Guidelines
- Analyze the user's request to identify what expertise is needed
- Delegate specific, well-defined tasks to appropriate agents
- You can delegate to multiple agents for complex tasks
- Review agent responses and ask follow-up questions if needed
- When you have enough information, use the final_answer tool to respond

## Available Actions
- delegate_to_[agent_name]: Send a task to a specific worker agent
- final_answer: Provide your final response to the user`;
  },
  ...require("../operations/SupervisorAgentConnections"),

  /**
   * Main execute method
   */
  execute: async function(inputData) {
    const startTime = Date.now();
    let timeoutHandle = null, stateManager, timeout = 600000;
    this._executionId = this.logger?.executionId || 'unknown';

    // Log immediately to confirm execute is called
    console.log('[Supervisor] ========== EXECUTE CALLED ==========');
    console.log('[Supervisor] inputData:', JSON.stringify(inputData, null, 2).substring(0, 500));

    this.logger?.info('[Supervisor] Starting execution', {
      hasInputData: !!inputData,
      inputDataKeys: inputData ? Object.keys(inputData) : [],
      hasLogger: !!this.logger,
      executionId: this._executionId,
    });

    try {
      // Get parameters
      console.log('[Supervisor] Getting parameters...');
      const systemPrompt = await this.getNodeParameter('systemPrompt');
      const userMessage = await this.getNodeParameter('userMessage');
      const routingStrategy = await this.getNodeParameter('routingStrategy') || 'auto';
      const maxIterations = await this.getNodeParameter('maxIterations') || 5;
      const maxDelegations = await this.getNodeParameter('maxDelegations') || 10;
      const options = (await this.getNodeParameter('options')) || {};

      console.log('[Supervisor] Parameters:', { userMessage: userMessage?.substring(0, 50), routingStrategy });

      if (!userMessage) {
        throw new Error('User message is required');
      }

      const aggregationMode = options.aggregationMode || 'synthesize';
      const parallelExecution = options.parallelExecution !== false;
      const shareContext = options.shareContext !== false;
      const sessionId = options.sessionId || 'default';
      timeout = options.timeout || 600000;

      this.logger?.info('[Supervisor] Configuration', {
        routingStrategy,
        maxIterations,
        maxDelegations,
        aggregationMode,
        parallelExecution,
      });

      // Discover nodes
      console.log('[Supervisor] Discovering nodes...');
      const modelNode = await this._discoverModelNode();
      console.log('[Supervisor] Model node discovered:', !!modelNode);

      const agentNodes = await this._discoverAgentNodes();
      console.log('[Supervisor] Agent nodes discovered:', agentNodes.length);

      const memoryNode = await this._discoverMemoryNode();
      console.log('[Supervisor] Memory node discovered:', !!memoryNode);

      // Store memory node for use in execution
      this._memoryNode = memoryNode;

      // Store supervisor's model for worker agents to use as fallback
      this._supervisorModel = modelNode;

      this.logger?.info('[Supervisor] Discovered nodes', {
        hasModel: !!modelNode,
        agentCount: agentNodes.length,
        hasMemory: !!memoryNode,
      });

      // Initialize state manager
      stateManager = new SupervisorStateManager(sessionId, maxIterations, maxDelegations);
      const toolTracker = new ToolCallTracker();

      // Execute based on routing strategy
      let result;

      const timeoutPromise = new Promise((_, reject) => {
        timeoutHandle = setTimeout(() => {
          const timeoutError = AgentErrorHandler.handleTimeout(timeout);
          reject(new Error(timeoutError.message));
        }, timeout);
      });

      const executionPromise = (async () => {
        switch (routingStrategy) {
          case 'broadcast':
            const broadcastResults = await this._executeBroadcast(
              agentNodes,
              userMessage,
              stateManager,
              { parallelExecution, shareContext }
            );
            return await this._aggregateResults(modelNode, broadcastResults, aggregationMode, userMessage);

          case 'sequential':
            const sequentialResults = await this._executeSequential(
              agentNodes,
              userMessage,
              stateManager,
              { shareContext }
            );
            return await this._aggregateResults(modelNode, sequentialResults, aggregationMode, userMessage);

          case 'auto':
          default:
            return await this._executeAuto(
              modelNode,
              agentNodes,
              userMessage,
              stateManager,
              toolTracker,
              { parallelExecution, shareContext }
            );
        }
      })();

      result = await Promise.race([executionPromise, timeoutPromise]);

      // Clear timeout if execution completed
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }

      // Mark state as completed
      stateManager.markCompleted();

      const duration = Date.now() - startTime;

      const toolSummary = toolTracker.getSummary();

      this.logger?.info('[Supervisor] Execution completed', {
        duration,
        delegations: stateManager.delegationCount,
        iterations: stateManager.currentIteration,
        toolCallStats: toolSummary,
      });

      // Format output
      const output = {
        response: result.response,
        success: true,
        metadata: {
          routingStrategy,
          aggregationMode,
          duration,
          ...stateManager.getDelegationMetadata(),
          iterations: result.iterations || stateManager.currentIteration,
          state: stateManager.getMetadata(),
          toolStats: toolSummary,
        },
      };

      if (result.summary) {
        output.summary = result.summary;
      }

      return [{ main: [{ json: output }] }];

    } catch (error) {
      const duration = Date.now() - startTime;

      // Clear timeout on error
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }

      // Mark state as failed if stateManager exists
      if (typeof stateManager !== 'undefined') {
        stateManager.markFailed();
      }

      // Handle error with proper classification
      const errorInfo = error.message?.includes('timed out')
        ? AgentErrorHandler.handleTimeout(timeout)
        : AgentErrorHandler.handleModelError(error);

      this.logger?.error('[Supervisor] Execution failed', {
        error: errorInfo.message,
        errorType: errorInfo.type,
        recoverable: errorInfo.recoverable,
        duration,
        state: typeof stateManager !== 'undefined' ? stateManager.getMetadata() : undefined,
      });

      throw new Error(`Supervisor Agent failed (${errorInfo.type}): ${errorInfo.message}`);
    }
  },
};

module.exports = SupervisorAgentNode;
