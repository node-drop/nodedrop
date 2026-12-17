const { parameter, retry } = require("@nodedrop/node-sdk");
/**
 * Salesforce Node
 *
 * Comprehensive Salesforce CRM integration supporting:
 * - Accounts: Create, read, update, delete, search, list
 * - Contacts: Create, read, update, delete, search, list
 * - Opportunities: Create, read, update, delete, search, list
 * - Leads: Create, read, update, delete, search, list
 * - Custom Objects: Create, read, update, delete
 * - Records: Generic CRUD operations on any Salesforce object
 * - Batch Operations: Batch create, update, delete
 * - Search: SOSL and SOQL queries
 *
 * Features:
 * - Template expressions support ({{json.field}})
 * - Automatic pagination handling
 * - Batch operation support
 * - Custom field mapping
 * - Error handling and retry logic
 */

const axios = require("axios");

const SalesforceNode = {
  category: "action",
  displayName: "Salesforce",
  name: "salesforce",
  group: ["crm", "salesforce"],
  version: 1,
  description: "Interact with Salesforce CRM - manage accounts, contacts, opportunities, and more",
  ai: {
    description: "Manage Accounts, Contacts, Leads, Opportunities and Custom Objects in Salesforce.",
    useCases: [
      "Sync new leads to Salesforce",
      "Update opportunity status",
      "Run SOQL queries"
    ],
    tags: ["salesforce", "crm", "enterprise", "lead", "opportunity"],
    rules: [
      "Use 'Query' for SOQL statements",
      "Batch operations for bulk updates"
    ],
    complexityScore: 3
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Salesforce",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "salesforce",
      displayName: "Salesforce API",
      required: true,
    },
  ],

  properties: [
    {
      displayName: "Salesforce API",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Salesforce API credentials",
      placeholder: "Select Salesforce API credentials...",
      allowedTypes: ["salesforce"],
    },
    {
      displayName: "Resource",
      name: "resource",
      type: "options",
      required: true,
      default: "account",
      description: "The Salesforce resource to operate on",
      options: [
        {
          name: "Account",
          value: "account",
          description: "Manage accounts",
        },
        {
          name: "Contact",
          value: "contact",
          description: "Manage contacts",
        },
        {
          name: "Opportunity",
          value: "opportunity",
          description: "Manage opportunities",
        },
        {
          name: "Lead",
          value: "lead",
          description: "Manage leads",
        },
        {
          name: "Custom Object",
          value: "customObject",
          description: "Manage custom objects",
        },
        {
          name: "Record",
          value: "record",
          description: "Generic record operations",
        },
        {
          name: "Query",
          value: "query",
          description: "Execute SOQL queries",
        },
      ],
      onchange: [
        {
          action: "setNodeParameter",
          target: "operation",
          value: "",
        },
      ],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["account", "contact", "opportunity", "lead"],
        },
      },
      default: "",
      options: [
        {
          name: "Create",
          value: "create",
          description: "Create a new record",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a record by ID",
        },
        {
          name: "Update",
          value: "update",
          description: "Update a record",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a record",
        },
        {
          name: "List",
          value: "list",
          description: "List records with pagination",
        },
        {
          name: "Search",
          value: "search",
          description: "Search records",
        },
        {
          name: "Batch Create",
          value: "batchCreate",
          description: "Create multiple records",
        },
        {
          name: "Batch Update",
          value: "batchUpdate",
          description: "Update multiple records",
        },
      ],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["customObject", "record"],
        },
      },
      default: "",
      options: [
        {
          name: "Create",
          value: "create",
          description: "Create a new record",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a record by ID",
        },
        {
          name: "Update",
          value: "update",
          description: "Update a record",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a record",
        },
        {
          name: "List",
          value: "list",
          description: "List records",
        },
      ],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["query"],
        },
      },
      default: "",
      options: [
        {
          name: "Execute Query",
          value: "execute",
          description: "Execute SOQL query",
        },
      ],
    },
    {
      displayName: "Record ID",
      name: "recordId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "001xx000003DHP or {{json.id}}",
      description: "The ID of the record to operate on",
      displayOptions: {
        show: {
          operation: ["get", "update", "delete"],
        },
      },
    },
    {
      displayName: "Object Type",
      name: "objectType",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Account or {{json.objectType}}",
      description: "Salesforce object type (Account, Contact, etc.)",
      displayOptions: {
        show: {
          resource: ["customObject", "record"],
        },
      },
    },
    {
      displayName: "Fields Mode",
      name: "fieldsMode",
      type: "options",
      default: "keyValue",
      description: "Choose how to define fields",
      displayOptions: {
        show: {
          operation: ["create", "update"],
        },
      },
      options: [
        {
          name: "Key-Value Pairs",
          value: "keyValue",
          description: "Define fields using key-value pairs",
        },
        {
          name: "JSON",
          value: "json",
          description: "Write JSON directly",
        },
      ],
    },
    {
      displayName: "Fields",
      name: "fieldsKeyValue",
      type: "collection",
      required: true,
      default: [],
      description: "Define record fields",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          fieldsMode: ["keyValue"],
          resource: ["account"],
        },
      },
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Field",
      },
      component: "RepeatingField",
      componentProps: {
        compact: false,
        fields: [
          {
            displayName: "Field Name",
            name: "key",
            type: "string",
            required: true,
            default: "",
            placeholder: "e.g., Name, Industry",
            description: "Salesforce field name",
          },
          {
            displayName: "Field Value",
            name: "value",
            type: "expression",
            required: true,
            default: "",
            placeholder: "e.g., Acme Corp or {{json.name}}",
            description: "Field value or expression",
          },
        ],
      },
    },
    {
      displayName: "Fields (JSON)",
      name: "fieldsJson",
      type: "json",
      required: true,
      default: "{}",
      placeholder: '{"Name": "Acme Corp", "Industry": "Technology"}',
      description: "Record fields as JSON",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          fieldsMode: ["json"],
        },
      },
    },
    {
      displayName: "Records",
      name: "records",
      type: "json",
      required: true,
      default: "[]",
      placeholder: '[{"Name": "Acme Corp"}, {"Name": "Tech Inc"}]',
      description: "Array of records for batch operations",
      displayOptions: {
        show: {
          operation: ["batchCreate", "batchUpdate"],
        },
      },
    },
    {
      displayName: "SOQL Query",
      name: "soqlQuery",
      type: "string",
      required: true,
      default: "",
      placeholder: "SELECT Id, Name FROM Account LIMIT 10",
      description: "SOQL query to execute",
      displayOptions: {
        show: {
          resource: ["query"],
          operation: ["execute"],
        },
      },
    },
    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      default: 10,
      description: "Number of records to return",
      displayOptions: {
        show: {
          operation: ["list", "search"],
        },
      },
    },
    {
      displayName: "Offset",
      name: "offset",
      type: "number",
      default: 0,
      description: "Number of records to skip",
      displayOptions: {
        show: {
          operation: ["list"],
        },
      },
    },
    {
      displayName: "Search Term",
      name: "searchTerm",
      type: "expression",
      default: "",
      placeholder: "search term or {{json.term}}",
      description: "Search term for record search",
      displayOptions: {
        show: {
          operation: ["search"],
        },
      },
    },
    {
      displayName: "Fields to Return",
      name: "fieldsReturn",
      type: "json",
      default: "[]",
      placeholder: '["Id", "Name", "Email"]',
      description: "Specific fields to return (empty = all)",
      displayOptions: {
        show: {
          operation: ["get", "list", "search"],
        },
      },
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional options",
      options: [
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
        {
          displayName: "Max Retries",
          name: "maxRetries",
          type: "number",
          default: 3,
          description: "Number of retry attempts",
        },
        {
          displayName: "Retry Delay (ms)",
          name: "retryDelay",
          type: "number",
          default: 1000,
          description: "Initial delay between retries",
        },
      ],
    },
  ],

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const resource = this.getNodeParameter("resource");
    const operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    try {
      const credentials = await this.getCredentials("salesforce");
      if (!credentials || !credentials.instanceUrl) {
        throw new Error("Salesforce credentials are required");
      }

      const timeout = options.timeout || 30000;
      const maxRetries = options.maxRetries ?? 3;
      const retryDelay = options.retryDelay || 1000;

      const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

      for (const item of itemsToProcess) {
        try {
          let result;

          switch (resource) {
            case "account":
            case "contact":
            case "opportunity":
            case "lead":
              result = await this.handleStandardObject(
                resource,
                operation,
                item,
                credentials,
                timeout,
                maxRetries,
                retryDelay
              );
              break;
            case "customObject":
            case "record":
              result = await this.handleCustomObject(
                operation,
                item,
                credentials,
                timeout,
                maxRetries,
                retryDelay
              );
              break;
            case "query":
              result = await this.handleQuery(
                operation,
                item,
                credentials,
                timeout,
                maxRetries,
                retryDelay
              );
              break;
            default:
              throw new Error(`Unknown resource: ${resource}`);
          }

          results.push({ json: result });
        } catch (error) {
          if (this.settings?.continueOnFail) {
            results.push({
              json: {
                success: false,
                error: error.message,
                resource,
                operation,
              },
            });
          } else {
            throw error;
          }
        }
      }

      return [{ main: results }];
    } catch (error) {
      this.logger.error("Salesforce Node Error:", {
        resource,
        operation,
        error: error.message,
      });
      throw error;
    }
  },

  async handleStandardObject(resource, operation, item, credentials, timeout, maxRetries, retryDelay) {
    const objectTypeMap = {
      account: "Account",
      contact: "Contact",
      opportunity: "Opportunity",
      lead: "Lead",
    };

    const objectType = objectTypeMap[resource];
    const recordId = this.resolveValue(this.getNodeParameter("recordId"), item.json);
    const fieldsMode = parameter(this, "fieldsMode", "keyValue");

    let fields = {};
    if (operation === "create" || operation === "update") {
      if (fieldsMode === "json") {
        const fieldsJson = this.getNodeParameter("fieldsJson");
        fields = typeof fieldsJson === "string" ? JSON.parse(fieldsJson) : fieldsJson;
      } else {
        const fieldsKeyValue = parameter(this, "fieldsKeyValue", []);
        fieldsKeyValue.forEach((field) => {
          fields[field.key] = field.value;
        });
      }
    }

    switch (operation) {
      case "create":
        return await this.createRecord(objectType, fields, credentials, timeout, maxRetries, retryDelay);
      case "get":
        return await this.getRecord(objectType, recordId, credentials, timeout, maxRetries, retryDelay);
      case "update":
        return await this.updateRecord(objectType, recordId, fields, credentials, timeout, maxRetries, retryDelay);
      case "delete":
        return await this.deleteRecord(objectType, recordId, credentials, timeout, maxRetries, retryDelay);
      case "list":
        return await this.listRecords(objectType, credentials, timeout, maxRetries, retryDelay);
      case "search":
        return await this.searchRecords(objectType, credentials, timeout, maxRetries, retryDelay);
      case "batchCreate":
        return await this.batchCreateRecords(objectType, credentials, timeout, maxRetries, retryDelay);
      case "batchUpdate":
        return await this.batchUpdateRecords(objectType, credentials, timeout, maxRetries, retryDelay);
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },

  async handleCustomObject(operation, item, credentials, timeout, maxRetries, retryDelay) {
    const objectType = this.resolveValue(this.getNodeParameter("objectType"), item.json);
    const recordId = this.resolveValue(this.getNodeParameter("recordId"), item.json);
    const fieldsMode = parameter(this, "fieldsMode", "keyValue");

    let fields = {};
    if (operation === "create" || operation === "update") {
      if (fieldsMode === "json") {
        const fieldsJson = this.getNodeParameter("fieldsJson");
        fields = typeof fieldsJson === "string" ? JSON.parse(fieldsJson) : fieldsJson;
      } else {
        const fieldsKeyValue = parameter(this, "fieldsKeyValue", []);
        fieldsKeyValue.forEach((field) => {
          fields[field.key] = field.value;
        });
      }
    }

    switch (operation) {
      case "create":
        return await this.createRecord(objectType, fields, credentials, timeout, maxRetries, retryDelay);
      case "get":
        return await this.getRecord(objectType, recordId, credentials, timeout, maxRetries, retryDelay);
      case "update":
        return await this.updateRecord(objectType, recordId, fields, credentials, timeout, maxRetries, retryDelay);
      case "delete":
        return await this.deleteRecord(objectType, recordId, credentials, timeout, maxRetries, retryDelay);
      case "list":
        return await this.listRecords(objectType, credentials, timeout, maxRetries, retryDelay);
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },

  async handleQuery(operation, item, credentials, timeout, maxRetries, retryDelay) {
    const soqlQuery = this.resolveValue(this.getNodeParameter("soqlQuery"), item.json);

    if (operation === "execute") {
      return await this.executeQuery(soqlQuery, credentials, timeout, maxRetries, retryDelay);
    }

    throw new Error(`Unknown operation: ${operation}`);
  },

  async getAccessToken(credentials, timeout, maxRetries, retryDelay) {
    if (credentials.authenticationType === "apiKey") {
      return credentials.apiKey;
    }

    // OAuth2 flow
    const tokenUrl = `${credentials.instanceUrl}/services/oauth2/token`;
    const data = {
      grant_type: "password",
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      username: credentials.username,
      password: credentials.password,
    };

    const response = await this.retryRequest(
      () =>
        axios.post(tokenUrl, data, {
          timeout,
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        }),
      maxRetries,
      retryDelay
    );

    return response.data.access_token;
  },

  async createRecord(objectType, fields, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const url = `${credentials.instanceUrl}/services/data/v57.0/sobjects/${objectType}`;

    const response = await this.retryRequest(
      () =>
        axios.post(url, fields, {
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return response.data;
  },

  async getRecord(objectType, recordId, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const url = `${credentials.instanceUrl}/services/data/v57.0/sobjects/${objectType}/${recordId}`;

    const response = await this.retryRequest(
      () =>
        axios.get(url, {
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return response.data;
  },

  async updateRecord(objectType, recordId, fields, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const url = `${credentials.instanceUrl}/services/data/v57.0/sobjects/${objectType}/${recordId}`;

    await this.retryRequest(
      () =>
        axios.patch(url, fields, {
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return { success: true, id: recordId };
  },

  async deleteRecord(objectType, recordId, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const url = `${credentials.instanceUrl}/services/data/v57.0/sobjects/${objectType}/${recordId}`;

    await this.retryRequest(
      () =>
        axios.delete(url, {
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return { success: true, id: recordId };
  },

  async listRecords(objectType, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const limit = parameter(this, "limit", 10);
    const offset = this.getNodeParameter("offset", 0);

    const query = `SELECT Id, Name FROM ${objectType} LIMIT ${limit} OFFSET ${offset}`;
    const url = `${credentials.instanceUrl}/services/data/v57.0/query`;

    const response = await this.retryRequest(
      () =>
        axios.get(url, {
          params: { q: query },
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return response.data;
  },

  async searchRecords(objectType, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const searchTerm = parameter(this, "searchTerm", "");

    const query = `SELECT Id, Name FROM ${objectType} WHERE Name LIKE '%${searchTerm}%'`;
    const url = `${credentials.instanceUrl}/services/data/v57.0/query`;

    const response = await this.retryRequest(
      () =>
        axios.get(url, {
          params: { q: query },
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return response.data;
  },

  async batchCreateRecords(objectType, credentials, timeout, maxRetries, retryDelay) {
    const records = parameter(this, "records", []);
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);

    const results = [];
    for (const record of records) {
      const result = await this.createRecord(objectType, record, credentials, timeout, maxRetries, retryDelay);
      results.push(result);
    }

    return { success: true, created: results.length, records: results };
  },

  async batchUpdateRecords(objectType, credentials, timeout, maxRetries, retryDelay) {
    const records = parameter(this, "records", []);
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);

    const results = [];
    for (const record of records) {
      if (!record.Id) {
        throw new Error("Record ID is required for batch update");
      }
      const { Id, ...fields } = record;
      const result = await this.updateRecord(objectType, Id, fields, credentials, timeout, maxRetries, retryDelay);
      results.push(result);
    }

    return { success: true, updated: results.length, records: results };
  },

  async executeQuery(soqlQuery, credentials, timeout, maxRetries, retryDelay) {
    const accessToken = await this.getAccessToken(credentials, timeout, maxRetries, retryDelay);
    const url = `${credentials.instanceUrl}/services/data/v57.0/query`;

    const response = await this.retryRequest(
      () =>
        axios.get(url, {
          params: { q: soqlQuery },
          timeout,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }),
      maxRetries,
      retryDelay
    );

    return response.data;
  },

  async retryRequest(requestFn, maxRetries, retryDelay) {
    return retry(requestFn, { method: "POST", maxRetries, retryDelay });
  },
};

module.exports = SalesforceNode;
