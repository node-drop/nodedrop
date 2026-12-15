/**
 * APIHelper - Service Layer Helper
 *
 * Provides direct access to NodeDrop services for internal API calls.
 * Uses direct service calls (bypassing HTTP) for better performance and security.
 */

const { WorkflowServiceDrizzle: WorkflowService } = require("../../../src/services/WorkflowService");
const { getCredentialService } = require("../../../src/services/CredentialService.factory");
const { variableServiceDrizzle: variables } = require("../../../src/services/VariableService.factory");
const { getExecutionServiceInstance } = require("../../../src/services/execution/ExecutionService.factory");

class APIHelper {
  constructor() {
    this.workflowService = new WorkflowService();
    this.credentialService = getCredentialService();
  }

  get executions() {
    return getExecutionServiceInstance(global.nodeService);
  }

  async createWorkflow(data, userId, workspaceId) {
    return await this.workflowService.createWorkflow(userId, data, { workspaceId });
  }

  async getWorkflow(workflowId, userId, workspaceId) {
    return await this.workflowService.getWorkflow(workflowId, userId, { workspaceId });
  }

  async listWorkflows(userId, workspaceId, query) {
    const params = { workspaceId };
    if (query.page) params.page = parseInt(query.page);
    if (query.limit) params.limit = parseInt(query.limit);
    if (query.search) params.search = query.search;
    if (query.active !== undefined) params.active = query.active;

    return await this.workflowService.listWorkflows(userId, params, { workspaceId });
  }

  async updateWorkflow(workflowId, userId, data, workspaceId) {
    return await this.workflowService.updateWorkflow(workflowId, userId, data, { workspaceId });
  }

  async deleteWorkflow(workflowId, userId, workspaceId) {
    return await this.workflowService.deleteWorkflow(workflowId, userId, { workspaceId });
  }

  async duplicateWorkflow(workflowId, userId, workspaceId) {
    return this.workflowService.duplicateWorkflow(workflowId, userId, undefined, { workspaceId });
  }

  async validateWorkflow(workflowId, userId, workspaceId) {
    const workflow = await this.getWorkflow(workflowId, userId, workspaceId);
    if (!workflow) throw new Error("Workflow not found");

    return { valid: true, workflow };
  }

  async getWorkflowTriggers(workflowId, userId, workspaceId) {
    const workflow = await this.getWorkflow(workflowId, userId, workspaceId);
    if (!workflow) throw Error("Workflow not found");
    return workflow.triggers ?? [];
  }

  async getUpcomingExecutions(workflowId, userId, workspaceId) {
    const workflow = await this.getWorkflow(workflowId, userId, workspaceId);
    if (!workflow) throw Error("Workflow not found");
    return this.workflowService.getUpcomingExecutions(workflow);
  }

  async createExecution(workflowId, userId, triggerData, workspaceId) {
    return this.executions.executeWorkflow(workflowId, userId, triggerData || {}, { workspaceId });
  }

  async getExecution(executionId, userId, workspaceId) {
    return this.executions.getExecution(executionId, userId, { workspaceId });
  }

  async listExecutions(userId, workspaceId, query) {
    const params = { workspaceId };
    if (query.page) params.page = parseInt(query.page);
    if (query.limit) params.limit = parseInt(query.limit);
    if (query.workflowId) params.workflowId = query.workflowId;
    if (query.status) params.status = query.status;
    if (query.fromDate) params.fromDate = new Date(query.fromDate);
    if (query.toDate) params.toDate = new Date(query.toDate);

    return await this.executions.listExecutions(userId, params, { workspaceId });
  }

  async cancelExecution(executionId, userId, workspaceId) {
    return this.executions.cancelExecution(executionId, userId, workspaceId);
  }

  async retryExecution(executionId, userId, workspaceId) {
    return this.executions.retryExecution(executionId, userId, workspaceId);
  }

  async deleteExecution(executionId, userId, workspaceId) {
    if (!await this.getExecution(executionId, userId, workspaceId)) throw Error("Execution not found");
    return this.executions.deleteExecution(executionId, workspaceId);
  }

  async getExecutionProgress(executionId, userId, workspaceId) {
    return this.executions.getExecutionProgress(executionId, userId, workspaceId);
  }

  async getExecutionStats(userId, workspaceId) {
    return this.executions.getExecutionStats(userId, { workspaceId });
  }

  async getScheduledExecutions(userId, workspaceId) {
    const result = await this.listWorkflows(userId, workspaceId, { active: true, limit: 100 });
    return Promise.all(result.workflows.map(async workflow => ({
      workflowId: workflow.id,
      upcoming: await this.getUpcomingExecutions(workflow.id, userId, workspaceId),
    })));
  }

  async createVariable(data, userId, workspaceId) {
    return variables.createVariable(userId, data.key ?? data.name, data.value, data.description,
      data.scope === "workflow" ? "LOCAL" : "GLOBAL", data.workflowId, { workspaceId });
  }

  async getVariable(variableId, userId, workspaceId) {
    return await variables.getVariable(variableId, userId, { workspaceId });
  }

  async listVariables(userId, workspaceId, filters) {
    const scope = filters.scope ? (filters.scope === "workflow" ? "LOCAL" : "GLOBAL") : undefined;
    return variables.getVariables(userId, filters.search, scope, filters.workflowId, { workspaceId });
  }

  async updateVariable(variableId, userId, data, workspaceId) {
    return await variables.updateVariable(variableId, userId, { ...data, key: data.key ?? data.name }, { workspaceId });
  }

  async deleteVariable(variableId, userId, workspaceId) {
    return await variables.deleteVariable(variableId, userId, { workspaceId });
  }

  async bulkCreateVariables(rows, userId, workspaceId) {
    return await variables.bulkUpsertVariables(userId, rows, { workspaceId });
  }

  async replaceInText(text, workflowId, userId, workspaceId) {
    return await variables.replaceVariablesInText(text, userId, { workspaceId });
  }

  async getCredential(credentialId, userId, workspaceId) {
    const rows = await this.listCredentials(userId, workspaceId);
    return rows.find(row => row.id === credentialId);
  }

  async listCredentials(userId, workspaceId, type, search) {
    const rows = await this.credentialService.getCredentials(userId, type || undefined, { workspaceId });
    return search ? rows.filter(row => row.name.toLowerCase().includes(search.toLowerCase())) : rows;
  }

  async listExpiringCredentials(userId, workspaceId, days) {
    return this.credentialService.getExpiringCredentials(userId, days ?? 7, { workspaceId });
  }
}

module.exports = APIHelper;
