/**
 * NodeDrop API Node
 *
 * Interact with NodeDrop's internal APIs:
 * - Workflows: Create, read, update, delete, list, duplicate, validate, get triggers, get upcoming executions
 * - Executions: Create, read, list, cancel, retry, delete, get progress, get stats, get scheduled
 * - Variables: Create, read, update, delete, list, bulk create, replace in text
 * - Credentials: List and inspect metadata only
 *
 * Features:
 * - Multi-tenant support with workspace context
 * - Direct service calls (no HTTP overhead)
 * - Continue on fail option
 * - Template expressions support
 */


const NodeDropNode = {

  category: "action",
  displayName: "NodeDrop",
  name: "nodedrop",
  group: ["internal", "api"],
  version: 1,
  description: "Interact with NodeDrop's internal APIs - manage workflows, executions, credentials, and variables",

  icon: "file:icon.svg",
  color: "#6366F1",

  inputs: ["main"],
  outputs: ["main"],

  properties: [
    {
      displayName: "Resource",
      name: "resource",
      type: "options",
      required: true,
      options: [
        { name: "Workflows", value: "workflows" },
        { name: "Executions", value: "executions" },
        { name: "Variables", value: "variables" },
        { name: "Credentials", value: "credentials" }
      ],
      onchange: [
        { action: "setNodeParameter", target: "operation", value: "" }
      ]
    },

    // Workflows Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["workflows"]
        }
      },
      options: [
        { name: "Create", value: "create", description: "Create a new workflow" },
        { name: "Get", value: "get", description: "Get workflow by ID" },
        { name: "List", value: "list", description: "List workflows" },
        { name: "Update", value: "update", description: "Update workflow" },
        { name: "Delete", value: "delete", description: "Delete workflow" },
        { name: "Duplicate", value: "duplicate", description: "Duplicate workflow" },
        { name: "Validate", value: "validate", description: "Validate workflow" },
        { name: "Get Triggers", value: "getTriggers", description: "Get workflow triggers" },
        { name: "Get Upcoming Executions", value: "getUpcomingExecutions", description: "Get scheduled executions" }
      ]
    },

    // Executions Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["executions"]
        }
      },
      options: [
        { name: "Create", value: "create", description: "Execute workflow" },
        { name: "Get", value: "get", description: "Get execution by ID" },
        { name: "List", value: "list", description: "List executions" },
        { name: "Cancel", value: "cancel", description: "Cancel execution" },
        { name: "Retry", value: "retry", description: "Retry failed execution" },
        { name: "Delete", value: "delete", description: "Delete execution" },
        { name: "Get Progress", value: "getProgress", description: "Get execution progress" },
        { name: "Get Stats", value: "getStats", description: "Get execution statistics" },
        { name: "Get Scheduled", value: "getScheduled", description: "Get scheduled executions" }
      ]
    },

    // Variables Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["variables"]
        }
      },
      options: [
        { name: "Create", value: "create", description: "Create variable" },
        { name: "Get", value: "get", description: "Get variable by ID" },
        { name: "List", value: "list", description: "List variables" },
        { name: "Update", value: "update", description: "Update variable" },
        { name: "Delete", value: "delete", description: "Delete variable" },
        { name: "Bulk Create", value: "bulkCreate", description: "Bulk create/update" },
        { name: "Replace In Text", value: "replaceInText", description: "Replace variables in text" }
      ]
    },

    // Credentials Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["credentials"]
        }
      },
      options: [
        { name: "Get", value: "get", description: "Get credential metadata" },
        { name: "List", value: "list", description: "List credential metadata" },
        { name: "List Expiring", value: "listExpiring", description: "Get expiring credentials" }
      ]
    },


    // Workflows Fields
    {
      displayName: "Name",
      name: "workflowName",
      type: "string",
      displayOptions: {
        show: { resource: ["workflows"], operation: ["create"] }
      }
    },

    {
      displayName: "Definition",
      name: "definition",
      type: "json",
      displayOptions: {
        show: { resource: ["workflows"], operation: ["create", "update"] }
      }
    },

    {
      displayName: "Description",
      name: "description",
      type: "string",
      displayOptions: {
        show: { resource: ["workflows"], operation: ["create", "update"] }
      }
    },

    {
      displayName: "Workflow ID",
      name: "workflowId",
      type: "expression",
      displayOptions: {
        show: {
          resource: ["workflows"],
          operation: ["get", "update", "delete", "duplicate", "validate", "getTriggers", "getUpcomingExecutions"]
        }
      }
    },

    {
      displayName: "Name",
      name: "name",
      type: "string",
      displayOptions: {
        show: { resource: ["workflows"], operation: ["update"] }
      }
    },

    {
      displayName: "Page",
      name: "page",
      type: "number",
      default: 1,
      displayOptions: {
        show: { resource: ["workflows"], operation: ["list"] }
      }
    },

    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      default: 20,
      displayOptions: {
        show: { resource: ["workflows"], operation: ["list"] }
      }
    },

    {
      displayName: "Search",
      name: "search",
      type: "string",
      displayOptions: {
        show: { resource: ["workflows"], operation: ["list"] }
      }
    },

    {
      displayName: "Active Only",
      name: "active",
      type: "boolean",
      default: false,
      displayOptions: {
        show: { resource: ["workflows"], operation: ["list"] }
      }
    },

    // Executions Fields
    {
      displayName: "Workflow ID",
      name: "executionWorkflowId",
      type: "expression",
      displayOptions: {
        show: {
          resource: ["executions"],
          operation: ["create", "list"]
        }
      }
    },

    {
      displayName: "Trigger Data",
      name: "triggerData",
      type: "json",
      displayOptions: {
        show: { resource: ["executions"], operation: ["create"] }
      }
    },

    {
      displayName: "Execution ID",
      name: "executionId",
      type: "expression",
      displayOptions: {
        show: {
          resource: ["executions"],
          operation: ["get", "cancel", "retry", "delete", "getProgress"]
        }
      }
    },

    {
      displayName: "Status",
      name: "status",
      type: "options",
      options: [
        { name: "All", value: "" },
        { name: "Success", value: "success" },
        { name: "Error", value: "error" },
        { name: "Running", value: "running" }
      ],
      displayOptions: {
        show: { resource: ["executions"], operation: ["list"] }
      }
    },

    {
      displayName: "From Date",
      name: "fromDate",
      type: "dateTime",
      displayOptions: {
        show: { resource: ["executions"], operation: ["list"] }
      }
    },

    {
      displayName: "To Date",
      name: "toDate",
      type: "dateTime",
      displayOptions: {
        show: { resource: ["executions"], operation: ["list"] }
      }
    },

    // Variables Fields
    {
      displayName: "Name",
      name: "variableName",
      type: "string",
      displayOptions: {
        show: { resource: ["variables"], operation: ["create", "update"] }
      }
    },

    {
      displayName: "Value",
      name: "value",
      type: "expression",
      displayOptions: {
        show: { resource: ["variables"], operation: ["create", "update"] }
      }
    },

    {
      displayName: "Scope",
      name: "scope",
      type: "options",
      options: [
        { name: "Global", value: "global" },
        { name: "Workflow", value: "workflow" }
      ],
      default: "global",
      displayOptions: {
        show: { resource: ["variables"], operation: ["create", "update", "list"] }
      }
    },

    {
      displayName: "Workflow ID",
      name: "variableWorkflowId",
      type: "expression",
      displayOptions: {
        show: {
          resource: ["variables"],
          operation: ["create", "update", "get", "delete", "replaceInText"]
        }
      }
    },

    {
      displayName: "Variable ID",
      name: "variableId",
      type: "expression",
      displayOptions: {
        show: { resource: ["variables"], operation: ["get", "delete"] }
      }
    },

    {
      displayName: "Search",
      name: "variableSearch",
      type: "string",
      displayOptions: {
        show: { resource: ["variables"], operation: ["list"] }
      }
    },

    {
      displayName: "Variables",
      name: "variables",
      type: "json",
      description: "Array of variables: [{name, value, scope, workflowId}]",
      displayOptions: {
        show: { resource: ["variables"], operation: ["bulkCreate"] }
      }
    },

    {
      displayName: "Text",
      name: "text",
      type: "string",
      displayOptions: {
        show: { resource: ["variables"], operation: ["replaceInText"] }
      }
    },

    // Credentials are metadata only. Workflows never receive credential data.
    {
      displayName: "Credential ID", name: "credentialId", type: "string", required: true,
      displayOptions: { show: { resource: ["credentials"], operation: ["get"] } }
    },
    {
      displayName: "Type", name: "type", type: "string", default: "",
      displayOptions: { show: { resource: ["credentials"], operation: ["list"] } }
    },
    {
      displayName: "Search", name: "credentialSearch", type: "string", default: "",
      displayOptions: { show: { resource: ["credentials"], operation: ["list"] } }
    },
    {
      displayName: "Days", name: "days", type: "number", default: 7,
      displayOptions: { show: { resource: ["credentials"], operation: ["listExpiring"] } }
    }
  ],

  async execute(inputData) {
    const resource = this.getNodeParameter("resource");
    const operation = this.getNodeParameter("operation");
    const workspaceId = this.workspaceId;
    const requested = this.getNodeParameter("workspace");
    if (!workspaceId || (requested && requested !== workspaceId)) throw Error("Use the workflow workspace");
    const userId = this.userId;

    const helper = new (require("../helpers/APIHelper"))();

    try {
      let result;

      switch (resource) {
        case "workflows":
          result = await this.handleWorkflows(helper, operation, inputData, userId, workspaceId);
          break;
        case "executions":
          result = await this.handleExecutions(helper, operation, inputData, userId, workspaceId);
          break;
        case "variables":
          result = await this.handleVariables(helper, operation, inputData, userId, workspaceId);
          break;
        case "credentials":
          result = await this.handleCredentials(helper, operation, inputData, userId, workspaceId);
          break;
        default:
          throw new Error(`Unknown resource: ${resource}`);
      }

      return [{ main: (Array.isArray(result) ? result : [result]).map(row => ({ json: row && typeof row === "object" ? row : { value: row ?? null } })) }];
    } catch (error) {
      this.logger.error(`NodeDrop API Error [${resource}/${operation}]:`, error);

      throw error;
    }
  },

  async handleWorkflows(helper, operation, inputData, userId, workspaceId) {
    const params = this.extractParameters(inputData);

    const workflowId = params.workflowId || this.getNodeParameter("workflowId");
    const name = params.workflowName || this.getNodeParameter("workflowName");
    const definition = params.definition || this.getNodeParameter("definition");
    const description = this.getNodeParameter("description");
    const updateName = params.workflowUpdateName || this.getNodeParameter("workflowUpdateName");

    const workflowData = {
      name: name,
      definition,
      description,
      ...params
    };

    if (operation === "update") {
      workflowData.name = updateName;
    }

    switch (operation) {
      case "create":
        return await helper.createWorkflow(workflowData, userId, workspaceId);
      case "get":
        return await helper.getWorkflow(workflowId, userId, workspaceId);
      case "list":
        return await helper.listWorkflows(userId, workspaceId, params);
      case "update":
        return await helper.updateWorkflow(workflowId, userId, workflowData, workspaceId);
      case "delete":
        return await helper.deleteWorkflow(workflowId, userId, workspaceId);
      case "duplicate":
        return await helper.duplicateWorkflow(workflowId, userId, workspaceId);
      case "validate":
        return await helper.validateWorkflow(workflowId, userId, workspaceId);
      case "getTriggers":
        return await helper.getWorkflowTriggers(workflowId, userId, workspaceId);
      case "getUpcomingExecutions":
        return await helper.getUpcomingExecutions(workflowId, userId, workspaceId);
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },

  async handleExecutions(helper, operation, inputData, userId, workspaceId) {
    const params = this.extractParameters(inputData);

    const workflowId = params.executionWorkflowId || this.getNodeParameter("executionWorkflowId");
    const executionId = params.executionId || this.getNodeParameter("executionId");
    const triggerData = this.getNodeParameter("triggerData");

    switch (operation) {
      case "create":
        return await helper.createExecution(workflowId, userId, triggerData, workspaceId);
      case "get":
        return await helper.getExecution(executionId, userId, workspaceId);
      case "list":
        return await helper.listExecutions(userId, workspaceId, params);
      case "cancel":
        return await helper.cancelExecution(executionId, userId, workspaceId);
      case "retry":
        return await helper.retryExecution(executionId, userId, workspaceId);
      case "delete":
        return await helper.deleteExecution(executionId, userId, workspaceId);
      case "getProgress":
        return await helper.getExecutionProgress(executionId, userId, workspaceId);
      case "getStats":
        return await helper.getExecutionStats(userId, workspaceId);
      case "getScheduled":
        return await helper.getScheduledExecutions(userId, workspaceId);
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },

  async handleVariables(helper, operation, inputData, userId, workspaceId) {
    const params = this.extractParameters(inputData);

    const variableId = params.variableId || this.getNodeParameter("variableId");
    const variableWorkflowId = params.variableWorkflowId || this.getNodeParameter("variableWorkflowId");
    const name = params.variableName || this.getNodeParameter("variableName");
    const value = params.value || this.getNodeParameter("value");
    const scope = this.getNodeParameter("scope");
    const variableSearch = this.getNodeParameter("variableSearch");
    const text = this.getNodeParameter("text");

    const variableData = {
      name,
      value,
      scope,
      workflowId: variableWorkflowId,
      ...params
    };

    const listParams = {
      ...params,
      scope,
      search: variableSearch
    };

    switch (operation) {
      case "create":
        return await helper.createVariable(variableData, userId, workspaceId);
      case "get":
        return await helper.getVariable(variableId, userId, workspaceId);
      case "list":
        return await helper.listVariables(userId, workspaceId, listParams);
      case "update":
        return await helper.updateVariable(variableId, userId, variableData, workspaceId);
      case "delete":
        return await helper.deleteVariable(variableId, userId, workspaceId);
      case "bulkCreate":
        return await helper.bulkCreateVariables(params.variables, userId, workspaceId);
      case "replaceInText":
        return await helper.replaceInText(text, variableWorkflowId, userId, workspaceId);
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },

  async handleCredentials(helper, operation, inputData, userId, workspaceId) {
    const params = this.extractParameters(inputData);

    const credentialId = params.credentialId || this.getNodeParameter("credentialId");
    const metadata = ({ id, name, type, expiresAt }) => ({ id, name, type, expiresAt });
    if (operation === "get") {
      const row = await helper.getCredential(credentialId, userId, workspaceId);
      if (!row) throw Error("Credential not found");
      return metadata(row);
    }
    if (operation === "list") {
      const rows = await helper.listCredentials(userId, workspaceId, this.getNodeParameter("type"), this.getNodeParameter("credentialSearch"));
      return rows.map(metadata);
    }
    if (operation === "listExpiring") {
      const rows = await helper.listExpiringCredentials(userId, workspaceId, this.getNodeParameter("days"));
      return rows.map(metadata);
    }
    throw Error("Manage credential changes in workspace settings");
  },

  extractParameters(inputData) {
    return inputData.main?.[0]?.[0]?.json ?? {};
  }
};

module.exports = NodeDropNode;
