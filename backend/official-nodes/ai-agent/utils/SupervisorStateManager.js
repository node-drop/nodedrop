const { AgentStateManager } = require('./agentLoopUtilities');
class SupervisorStateManager extends AgentStateManager {
  constructor(sessionId, maxIterations, maxDelegations) {
    super(sessionId, maxIterations);
    this.maxDelegations = maxDelegations;
    this.delegationCount = 0;
    this.delegationHistory = [];
    this.agentResults = new Map();
  }

  /**
   * Record a delegation to a worker agent
   * @param {string} agentId - ID of the agent delegated to
   * @param {string} agentName - Name of the agent
   * @param {string} task - Task description
   * @returns {string} Delegation tracking ID
   */
  recordDelegation(agentId, agentName, task) {
    this.delegationCount++;
    const delegationId = `del_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    this.delegationHistory.push({
      delegationId,
      agentId,
      agentName,
      task,
      timestamp: Date.now(),
      status: 'pending',
      result: null,
      duration: null,
    });

    return delegationId;
  }

  /**
   * Complete a delegation with result
   * @param {string} delegationId - Delegation tracking ID
   * @param {Object} result - Result from the worker agent
   */
  completeDelegation(delegationId, result) {
    const delegation = this.delegationHistory.find(d => d.delegationId === delegationId);
    if (delegation) {
      delegation.status = result.success !== false ? 'completed' : 'failed';
      delegation.result = result;
      delegation.duration = Date.now() - delegation.timestamp;
      this.agentResults.set(delegation.agentId, result);
    }
  }

  /**
   * Check if max delegations reached
   * @returns {boolean}
   */
  hasReachedMaxDelegations() {
    return this.delegationCount >= this.maxDelegations;
  }

  /**
   * Get delegation metadata
   * @returns {Object}
   */
  getDelegationMetadata() {
    return {
      totalDelegations: this.delegationCount,
      delegationHistory: this.delegationHistory.map(d => ({
        agentName: d.agentName,
        task: d.task.substring(0, 100),
        status: d.status,
        duration: d.duration,
      })),
      agentResults: Object.fromEntries(this.agentResults),
    };
  }
}
module.exports = SupervisorStateManager;
