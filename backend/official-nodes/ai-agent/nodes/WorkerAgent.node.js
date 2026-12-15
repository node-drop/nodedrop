/**
 * Worker Agent Node
 *
 * A specialized agent designed to be called by a Supervisor Agent.
 * Unlike the regular AI Agent, this node doesn't have a main input -
 * it receives tasks programmatically from the Supervisor.
 *
 * Features:
 * - Designed for multi-agent orchestration
 * - Receives tasks from Supervisor Agent
 * - Has its own Model, Memory, and Tool connections
 * - Supports context sharing between agents
 * - Returns structured results to Supervisor
 *
 * Architecture:
 * - No main input (tasks come from Supervisor)
 * - Model connection: Required - provides AI reasoning
 * - Memory connection: Optional - manages conversation history
 * - Tool connections: Optional - extends agent capabilities
 */


const WorkerAgentNode = {
  category: 'service',  // Indicates this is a service node for Supervisor
  displayName: 'AI Worker Agent',
  name: 'ai-worker-agent',
  group: ['ai', 'agent', 'orchestration'],
  version: 1,
  description: 'Specialized agent for multi-agent orchestration - receives tasks from Supervisor',
  style: { width: '130px' },  // Custom styles for Worker Agent
  ai: {
    description: "A worker agent designed to be orchestrated by a Supervisor Agent. Configure its specialty via system prompt and connect appropriate tools. Does NOT receive workflow input directly.",
    useCases: [
      "Research specialist in a multi-agent team",
      "Code writer in a development pipeline",
      "Data analyst in a processing workflow",
      "Content editor in a creation pipeline",
      "Customer support specialist for routing"
    ],
    tags: ["worker", "agent", "multi-agent", "specialist", "delegation"],
    rules: [
      "MUST be connected to a Supervisor Agent's agentService input",
      "MUST connect a model node (openai-model or anthropic-model) to modelService input",
      "Configure system prompt to define the agent's specialty",
      "Does NOT receive input from workflow flow - only from Supervisor"
    ],
    recommendations: {
      connectsTo: ["supervisor-agent"],
      inputs: {
        modelService: ["openai-model", "anthropic-model"],
        memoryService: ["buffer-memory", "window-memory"],
        toolService: ["http-request-tool", "calculator-tool", "knowledge-base-tool"]
      }
    },
    complexityScore: 6
  },
  icon: 'lucide:bot',
  color: '#3498DB',
  defaults: {
    name: 'Worker Agent',
    specialty: 'General Assistant',
    systemPrompt: 'You are a helpful AI assistant.',
    maxIterations: 10,
  },
  // No 'main' input - this node is called by Supervisor
  inputs: ['modelService', 'memoryService', 'toolService'],
  outputs: ['agentService'],  // Output to connect to Supervisor's agent input
  outputsConfig: {
    agentService: { position: 'top', displayName: 'To Supervisor' },
  },
  inputsConfig: {
    modelService: { position: 'bottom', displayName: 'Model', required: true },
    memoryService: { position: 'bottom', displayName: 'Memory', required: false },
    toolService: { position: 'bottom', displayName: 'Tools', required: false, multiple: true },
  },
  ...require("../properties/WorkerAgent"),

  /**
   * Emit a node event for real-time UI updates
   *
   * IMPORTANT FOR DEEP NESTED NODES:
   * When building nodes that orchestrate other service nodes (like this Worker Agent),
   * you MUST emit node events for visual indicators to work in the UI:
   *
   * 1. Every service node (Model, Tool, Memory, etc.) needs _serviceNodeId set when bound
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

    this.logger?.debug(`[Worker Agent] Emitting ${eventType} event`, {
      nodeId: nodeConfig._serviceNodeId,
      eventType,
    });

    global.realtimeExecutionEngine.emit(eventType, eventData);
  },
  ...require("../operations/WorkerAgentConnections"),
  ...require("../operations/WorkerAgentTasks"),

  /**
   * Get agent definition for Supervisor
   * Returns metadata about this agent's capabilities
   */
  getAgentDefinition: function() {
    return {
      name: this.getNodeParameter?.('name') || 'Worker Agent',
      specialty: this.getNodeParameter?.('specialty') || 'General Assistant',
      description: this.getNodeParameter?.('systemPrompt')?.substring(0, 200) || '',
      identifier: this.identifier,
    };
  },
  ...require("../operations/WorkerAgentLoop"),

  /**
   * Standard execute method (not used for Worker Agent)
   * Worker agents are called via executeTask() by Supervisor
   */
  execute: async function(inputData) {
    // This node doesn't execute in normal workflow flow
    // It's called by Supervisor via executeTask()
    this.logger?.warn('[Worker Agent] execute() called directly - this node should be called by Supervisor Agent');

    return [{
      main: [{
        json: {
          error: 'Worker Agent should be connected to a Supervisor Agent, not used directly in workflow',
          hint: 'Connect this node to a Supervisor Agent\'s "Agents" input',
        }
      }]
    }];
  },
};

module.exports = WorkerAgentNode;
