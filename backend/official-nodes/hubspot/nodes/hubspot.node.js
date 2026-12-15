/**
 * HubSpot Node
 *
 * Comprehensive HubSpot CRM integration supporting:
 * - Contacts: Create, read, update, delete, search, list
 * - Companies: Create, read, update, delete, search, list
 * - Deals: Create, read, update, delete, search, list
 * - Pipelines: List, get stages
 * - Custom Objects: Create, read, update, delete
 * - Associations: Create, delete between objects
 * - Batch Operations: Batch create, update, delete
 * - Search: Advanced search with filters
 *
 * Features:
 * - Template expressions support ({{json.field}})
 * - Automatic pagination handling
 * - Batch operation support
 * - Custom property mapping
 * - Error handling and retry logic
 */
const { parameter } = require("@nodedrop/node-sdk");

const HubSpotNode = {
  category: "action",
  displayName: "HubSpot",
  name: "hubspot",
  group: ["crm", "hubspot"],
  version: 1,
  description: "Interact with HubSpot CRM - manage contacts, companies, deals, and more",
  ai: {
    description: "Manage Contacts, Companies, Deals, Pipelines, and Custom Objects in HubSpot.",
    useCases: [
      "Add new contact from web form",
      "Update deal stage on payment",
      "Search companies by domain"
    ],
    tags: ["hubspot", "crm", "lead", "contact", "deal"],
    rules: [
      "Use 'Search' operation for complex filtering",
      "Batch operations handle pagination automatically"
    ],
    complexityScore: 3
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "HubSpot",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "hubspot",
      displayName: "HubSpot API",
      required: true,
    },
  ],
  ...require("../properties/hubspot"),
  ...require("../operations/options"),

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const resource = this.getNodeParameter("resource");
    let operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    // Validate operation is valid for the selected resource
    const validOperations = {
      contact: ["create", "get", "update", "delete", "list", "search", "batchCreate", "batchUpdate"],
      company: ["create", "get", "update", "delete", "list", "search", "batchCreate", "batchUpdate"],
      deal: ["create", "get", "update", "delete", "list", "search", "batchCreate", "batchUpdate"],
      pipeline: ["list", "get", "getStages"],
      customObject: ["create", "get", "update", "delete", "list"],
      association: ["create", "delete", "list"],
      search: ["search"],
    };

    if (!operation || !validOperations[resource]?.includes(operation)) {
      throw new Error(`Invalid operation "${operation}" for resource "${resource}". Please select a valid operation.`);
    }

    try {
      const credentials = await this.getCredentials("hubspot");
      if (!credentials || !credentials.apiKey) {
        throw new Error("HubSpot API key is required");
      }

      const apiKey = credentials.apiKey;
      const timeout = options.timeout || 30000;
      const maxRetries = options.maxRetries ?? 3;
      const retryDelay = options.retryDelay || 1000;

      const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

      for (const item of itemsToProcess) {
        try {
          let result;

          switch (resource) {
            case "contact":
              result = await this.handleContact(operation, item, apiKey, timeout, maxRetries, retryDelay);
              break;
            case "company":
              result = await this.handleCompany(operation, item, apiKey, timeout, maxRetries, retryDelay);
              break;
            case "deal":
              result = await this.handleDeal(operation, item, apiKey, timeout, maxRetries, retryDelay);
              break;
            case "pipeline":
              result = await this.handlePipeline(operation, item, apiKey, timeout, maxRetries, retryDelay);
              break;
            case "customObject":
              result = await this.handleCustomObject(operation, item, apiKey, timeout, maxRetries, retryDelay);
              break;
            case "association":
              result = await this.handleAssociation(operation, item, apiKey, timeout, maxRetries, retryDelay);
              break;
            case "search":
              result = await this.handleSearch(operation, item, apiKey, timeout, maxRetries, retryDelay);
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
      this.logger.error("HubSpot Node Error:", {
        resource,
        operation,
        error: error.message,
      });
      throw error;
    }
  },

  /**
   * Convert key-value pairs to properties object
   */
  convertPropertiesToObject(item) {
    const propertiesMode = parameter(this, "propertiesMode", "keyValue");

    if (propertiesMode === "json") {
      const propertiesJson = this.getNodeParameter("propertiesJson");
      return typeof propertiesJson === "string" ? JSON.parse(propertiesJson) : propertiesJson;
    }

    // Key-Value mode - handle collection format
    const propertiesArray = parameter(this, "propertiesKeyValue", []);
    const props = {};

    propertiesArray.forEach((item) => {
      const key = item.key;
      const value = item.value;

      if (key) {
        let resolvedValue = this.resolveValue(value, item.json);
        props[key] = resolvedValue;
      }
    });

    return props;
  },
  ...require("../operations/records"),
  ...require("../operations/relationships"),
  ...require("../transport/client"),

  resolveValue(value, data) {
    if (typeof value !== "string") {
      return value;
    }

    return value.replace(/\{\{json\.([^}]+)\}\}/g, (match, path) => {
      const keys = path.split(".");
      let result = data;

      for (const key of keys) {
        if (result && typeof result === "object" && key in result) {
          result = result[key];
        } else {
          return match;
        }
      }

      return result !== undefined ? result : match;
    });
  },
};

module.exports = HubSpotNode;
