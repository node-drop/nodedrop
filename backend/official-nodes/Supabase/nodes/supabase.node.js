const { parameter } = require("@nodedrop/node-sdk");
/**
 * Supabase Node - Complete Supabase operations
 * Supports: Row operations, RPC functions, Storage, and more
 */

const SupabaseNode = {
  displayName: "Supabase",
  name: "supabase",
  group: ["database"],
  version: 1,
  description: "Interact with Supabase - Database operations, Storage, RPC functions",
  icon: "file:icon.svg",
  color: "#3ECF8E",
  defaults: {
    name: "Supabase",
  },
  inputs: ["main"],
  outputs: ["main"],
  credentials: [
    {
      name: "supabase",
      required: false,
    },
    {
      name: "supabaseApi",
      required: false,
    },
  ],
  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Supabase credentials (Service Role or API Key)",
      placeholder: "Select credentials...",
      allowedTypes: ["supabase", "supabaseApi"],
    },
    {
      displayName: "Resource",
      name: "resource",
      type: "options",
      default: "row",
      required: true,
      options: [
        {
          name: "Row",
          value: "row",
          description: "Perform operations on database rows",
        },
        {
          name: "RPC",
          value: "rpc",
          description: "Call stored procedures/functions",
        },
      ],
      description: "The resource to operate on",
    },

    // ============================================
    // ROW OPERATIONS
    // ============================================
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["row"],
        },
      },
      default: "get",
      required: true,
      options: [
        {
          name: "Create",
          value: "create",
          description: "Insert new rows",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete rows",
        },
        {
          name: "Get",
          value: "get",
          description: "Retrieve rows",
        },
        {
          name: "Get All",
          value: "getAll",
          description: "Retrieve all rows matching criteria",
        },
        {
          name: "Update",
          value: "update",
          description: "Update existing rows",
        },
      ],
      description: "The operation to perform",
    },

    // Table selection for row operations
    {
      displayName: "Table",
      name: "table",
      type: "autocomplete",
      typeOptions: {
        loadOptionsMethod: "getTables",
      },
      displayOptions: {
        show: {
          resource: ["row"],
        },
      },
      default: "",
      required: true,
      description: "Select a table from the database",
      placeholder: "Search and select table...",
    },

    // ============================================
    // CREATE OPERATION
    // ============================================
    {
      displayName: "Columns Map",
      name: "columnsMap",
      type: "columnsMap",
      typeOptions: {
        loadOptionsMethod: "getColumnsForMap",
        loadOptionsDependsOn: ["table"],
      },
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["create", "update"],
        },
      },
      default: {},
      description: "Map column names to values using expressions",
      placeholder: "Enter value or expression...",
    },

    // ============================================
    // GET OPERATION
    // ============================================
    {
      displayName: "Row ID",
      name: "rowId",
      type: "string",
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["get"],
        },
      },
      default: "",
      required: true,
      description: "ID of the row to retrieve",
      placeholder: "123",
    },

    // ============================================
    // GET ALL OPERATION
    // ============================================
    {
      displayName: "Return All",
      name: "returnAll",
      type: "boolean",
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["getAll"],
        },
      },
      default: true,
      description: "Return all results or limit the number of rows",
    },
    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["getAll"],
          returnAll: [false],
        },
      },
      default: 50,
      description: "Maximum number of rows to return",
    },

    // ============================================
    // FILTERS (for GET ALL, UPDATE, DELETE)
    // ============================================
    {
      displayName: "Filters",
      name: "filters",
      type: "collection",
      placeholder: "Add Filter",
      default: {},
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["getAll", "update", "delete"],
        },
      },
      options: [
        {
          displayName: "Column",
          name: "column",
          type: "string",
          default: "",
          description: "Column name to filter on",
          placeholder: "id",
        },
        {
          displayName: "Operator",
          name: "operator",
          type: "options",
          default: "eq",
          options: [
            { name: "Equals (eq)", value: "eq" },
            { name: "Not Equals (neq)", value: "neq" },
            { name: "Greater Than (gt)", value: "gt" },
            { name: "Greater Than or Equal (gte)", value: "gte" },
            { name: "Less Than (lt)", value: "lt" },
            { name: "Less Than or Equal (lte)", value: "lte" },
            { name: "Like", value: "like" },
            { name: "ILike (case insensitive)", value: "ilike" },
            { name: "Is", value: "is" },
            { name: "In", value: "in" },
            { name: "Contains", value: "cs" },
            { name: "Contained By", value: "cd" },
          ],
          description: "Filter operator",
        },
        {
          displayName: "Value",
          name: "value",
          type: "string",
          default: "",
          description: "Value to filter by",
          placeholder: "value",
        },
      ],
      description: "Filters to apply to the query",
    },

    // ============================================
    // SELECT COLUMNS
    // ============================================
    {
      displayName: "Select Columns",
      name: "selectColumns",
      type: "string",
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["get", "getAll"],
        },
      },
      default: "*",
      description: "Columns to select (comma-separated or *)",
      placeholder: "id,name,email",
    },

    // ============================================
    // SORT
    // ============================================
    {
      displayName: "Sort",
      name: "sort",
      type: "collection",
      placeholder: "Add Sort",
      default: {},
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["getAll"],
        },
      },
      options: [
        {
          displayName: "Column",
          name: "column",
          type: "string",
          default: "",
          description: "Column to sort by",
          placeholder: "created_at",
        },
        {
          displayName: "Direction",
          name: "direction",
          type: "options",
          default: "asc",
          options: [
            { name: "Ascending", value: "asc" },
            { name: "Descending", value: "desc" },
          ],
          description: "Sort direction",
        },
      ],
      description: "Sort order for results",
    },

    // ============================================
    // UPDATE/DELETE - MATCH COLUMNS
    // ============================================
    {
      displayName: "Match Columns",
      name: "matchColumns",
      type: "string",
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["update", "delete"],
        },
      },
      default: "id",
      description: "Columns to match for update/delete (comma-separated)",
      placeholder: "id",
    },
    {
      displayName: "Match Values",
      name: "matchValues",
      type: "string",
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["update", "delete"],
        },
      },
      default: "",
      required: true,
      description: "Values to match (comma-separated, in same order as columns)",
      placeholder: "123",
    },

    // ============================================
    // RPC OPERATIONS
    // ============================================
    {
      displayName: "Function Name",
      name: "functionName",
      type: "string",
      displayOptions: {
        show: {
          resource: ["rpc"],
        },
      },
      default: "",
      required: true,
      description: "Name of the stored procedure/function to call",
      placeholder: "my_function",
    },
    {
      displayName: "Parameters",
      name: "rpcParameters",
      type: "json",
      displayOptions: {
        show: {
          resource: ["rpc"],
        },
      },
      default: "{}",
      description: "Parameters to pass to the function (JSON object)",
      placeholder: '{"param1": "value1", "param2": 123}',
      typeOptions: {
        rows: 5,
      },
    },

    // ============================================
    // ADDITIONAL OPTIONS
    // ============================================
    {
      displayName: "Additional Options",
      name: "additionalOptions",
      type: "collection",
      placeholder: "Add Option",
      default: {},
      displayOptions: {
        show: {
          resource: ["row"],
          operation: ["create", "update"],
        },
      },
      options: [
        {
          displayName: "Return Representation",
          name: "returnRepresentation",
          type: "options",
          default: "full",
          options: [
            { name: "Full", value: "full" },
            { name: "Minimal", value: "minimal" },
            { name: "Headers Only", value: "headers-only" },
          ],
          description: "What to return after insert/update",
        },
        {
          displayName: "Upsert",
          name: "upsert",
          type: "boolean",
          default: false,
          description: "Perform an upsert (insert or update if exists)",
        },
        {
          displayName: "On Conflict",
          name: "onConflict",
          type: "string",
          default: "",
          description: "Columns to check for conflicts (for upsert)",
          placeholder: "id,email",
        },
      ],
      description: "Additional options for the operation",
    },
  ],

  execute: async function (inputData) {
    const items = inputData.main?.[0] || [];
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];
    const results = [];

    // Get credentials (try both types)
    let host, apiKey;
    try {
      let credentials;

      // Try supabaseApi first (new API key credentials)
      try {
        credentials = await this.getCredentials("supabaseApi");
        if (credentials && credentials.host) {
          host = credentials.host.replace(/\/$/, "");
          apiKey = credentials.apiKey;
        }
      } catch (e) {
        // If supabaseApi fails, try legacy supabase credentials
        credentials = await this.getCredentials("supabase");
        if (credentials && credentials.host) {
          host = credentials.host.replace(/\/$/, "");
          apiKey = credentials.serviceRole;
        }
      }

      if (!host || !apiKey) {
        throw new Error("Supabase credentials are required. Please select credentials in the Authentication field.");
      }
    } catch (error) {
      throw new Error(`Failed to get credentials: ${error.message}`);
    }

    const resource = await this.getNodeParameter("resource");
    const fetch = require("node-fetch");

    for (let i = 0; i < itemsToProcess.length; i++) {
      const item = itemsToProcess[i];

      try {
        if (resource === "row") {
          const operation = await this.getNodeParameter("operation");
          const table = await this.getNodeParameter("table");

          let url = `${host}/rest/v1/${table}`;
          let method = "GET";
          let body = null;
          const headers = {
            "apikey": apiKey,
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Prefer": "return=representation",
          };

          switch (operation) {
            case "create": {
              method = "POST";
              const columnsMap = await this.getNodeParameter("columnsMap", i);
              const additionalOptions = await parameter(this, "additionalOptions", {});

              let data;
              if (typeof columnsMap === "string") {
                try {
                  data = JSON.parse(columnsMap);
                } catch (e) {
                  throw new Error(`Invalid JSON in columnsMap: ${e.message}`);
                }
              } else {
                data = columnsMap || {};
              }

              // Filter out empty values
              const filteredData = {};
              for (const [key, value] of Object.entries(data)) {
                if (value !== "" && value !== null && value !== undefined) {
                  filteredData[key] = value;
                }
              }

              if (Object.keys(filteredData).length === 0) {
                throw new Error("No data provided for insert");
              }

              body = JSON.stringify(filteredData);

              // Handle additional options
              if (additionalOptions.returnRepresentation) {
                headers["Prefer"] = `return=${additionalOptions.returnRepresentation}`;
              }
              if (additionalOptions.upsert) {
                headers["Prefer"] += ",resolution=merge-duplicates";
                if (additionalOptions.onConflict) {
                  url += `?on_conflict=${additionalOptions.onConflict}`;
                }
              }

              break;
            }

            case "get": {
              const rowId = await this.getNodeParameter("rowId");
              const selectColumns = await parameter(this, "selectColumns", "*");

              url += `?id=eq.${rowId}`;
              if (selectColumns && selectColumns !== "*") {
                url += `&select=${selectColumns}`;
              }

              headers["Prefer"] = "return=representation";
              break;
            }

            case "getAll": {
              const returnAll = await parameter(this, "returnAll", true);
              const selectColumns = await parameter(this, "selectColumns", "*");
              const filters = await parameter(this, "filters", {});
              const sort = await parameter(this, "sort", {});

              let queryParams = [];

              // Add select columns
              if (selectColumns && selectColumns !== "*") {
                queryParams.push(`select=${selectColumns}`);
              }

              // Add filters
              if (filters.column && filters.operator && filters.value !== undefined) {
                queryParams.push(`${filters.column}=${filters.operator}.${filters.value}`);
              }

              // Add sort
              if (sort.column) {
                const direction = sort.direction === "desc" ? ".desc" : "";
                queryParams.push(`order=${sort.column}${direction}`);
              }

              // Add limit
              if (!returnAll) {
                const limit = await parameter(this, "limit", 50);
                queryParams.push(`limit=${limit}`);
              }

              if (queryParams.length > 0) {
                url += `?${queryParams.join("&")}`;
              }

              break;
            }

            case "update": {
              method = "PATCH";
              const columnsMap = await this.getNodeParameter("columnsMap", i);
              const matchColumns = await parameter(this, "matchColumns", "id");
              const matchValues = await this.getNodeParameter("matchValues");
              const additionalOptions = await parameter(this, "additionalOptions", {});

              let data;
              if (typeof columnsMap === "string") {
                try {
                  data = JSON.parse(columnsMap);
                } catch (e) {
                  throw new Error(`Invalid JSON in columnsMap: ${e.message}`);
                }
              } else {
                data = columnsMap || {};
              }

              // Filter out empty values
              const filteredData = {};
              for (const [key, value] of Object.entries(data)) {
                if (value !== "" && value !== null && value !== undefined) {
                  filteredData[key] = value;
                }
              }

              if (Object.keys(filteredData).length === 0) {
                throw new Error("No data provided for update");
              }

              body = JSON.stringify(filteredData);

              // Build match query
              const columns = matchColumns.split(",").map(c => c.trim());
              const values = matchValues.split(",").map(v => v.trim());

              if (columns.length !== values.length) {
                throw new Error("Number of match columns must equal number of match values");
              }

              const matchQuery = columns.map((col, idx) => `${col}=eq.${values[idx]}`).join("&");
              url += `?${matchQuery}`;

              // Handle additional options
              if (additionalOptions.returnRepresentation) {
                headers["Prefer"] = `return=${additionalOptions.returnRepresentation}`;
              }

              break;
            }

            case "delete": {
              method = "DELETE";
              const matchColumns = await parameter(this, "matchColumns", "id");
              const matchValues = await this.getNodeParameter("matchValues");

              // Build match query
              const columns = matchColumns.split(",").map(c => c.trim());
              const values = matchValues.split(",").map(v => v.trim());

              if (columns.length !== values.length) {
                throw new Error("Number of match columns must equal number of match values");
              }

              const matchQuery = columns.map((col, idx) => `${col}=eq.${values[idx]}`).join("&");
              url += `?${matchQuery}`;

              headers["Prefer"] = "return=representation";
              break;
            }
          }

          // Execute request
          this.logger.info(`[Supabase] ${method} ${url}`);

          const response = await fetch(url, {
            method,
            headers,
            body,
          });

          const responseText = await response.text();
          let responseData;

          try {
            responseData = responseText ? JSON.parse(responseText) : null;
          } catch (e) {
            responseData = responseText;
          }

          if (!response.ok) {
            throw new Error(`Supabase API error (${response.status}): ${JSON.stringify(responseData)}`);
          }

          results.push({
            json: {
              success: true,
              operation,
              data: responseData,
              statusCode: response.status,
            },
          });

        } else if (resource === "rpc") {
          // RPC function call
          const functionName = await this.getNodeParameter("functionName");
          const rpcParametersStr = await parameter(this, "rpcParameters", "{}");

          let rpcParameters;
          try {
            rpcParameters = JSON.parse(rpcParametersStr);
          } catch (e) {
            throw new Error(`Invalid JSON in parameters: ${e.message}`);
          }

          const url = `${host}/rest/v1/rpc/${functionName}`;
          const headers = {
            "apikey": apiKey,
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          };

          this.logger.info(`[Supabase] RPC call to ${functionName}`);

          const response = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(rpcParameters),
          });

          const responseText = await response.text();
          let responseData;

          try {
            responseData = responseText ? JSON.parse(responseText) : null;
          } catch (e) {
            responseData = responseText;
          }

          if (!response.ok) {
            throw new Error(`Supabase RPC error (${response.status}): ${JSON.stringify(responseData)}`);
          }

          results.push({
            json: {
              success: true,
              function: functionName,
              data: responseData,
              statusCode: response.status,
            },
          });
        }

      } catch (error) {
        this.logger.error(`[Supabase] Error: ${error.message}`);

        const continueOnFail = this.settings?.continueOnFail ?? false;
        if (continueOnFail) {
          results.push({
            json: {
              error: true,
              errorMessage: error.message,
            },
          });
        } else {
          throw error;
        }
      }
    }

    return [{ main: results }];
  },

  /**
   * Load options methods
   */
  loadOptions: {
    /**
     * Get list of tables from Supabase
     */
    async getTables() {
      let host, apiKey;

      try {
        let credentials;

        // Try supabaseApi first
        try {
          credentials = await this.getCredentials("supabaseApi");
          if (credentials && credentials.host) {
            host = credentials.host.replace(/\/$/, "");
            apiKey = credentials.apiKey;
          }
        } catch (e) {
          // Try legacy supabase credentials
          credentials = await this.getCredentials("supabase");
          if (credentials && credentials.host) {
            host = credentials.host.replace(/\/$/, "");
            apiKey = credentials.serviceRole;
          }
        }

        if (!host || !apiKey) {
          return [
            {
              name: "No credentials selected",
              value: "",
              description: "Please select Supabase credentials first",
            },
          ];
        }
      } catch (error) {
        return [
          {
            name: "Error: Credentials required",
            value: "",
            description: error.message,
          },
        ];
      }

      try {
        const fetch = require("node-fetch");

        // Query information_schema to get tables
        const url = `${host}/rest/v1/rpc/get_tables`;

        // Fallback: try to get tables via PostgREST introspection
        const response = await fetch(`${host}/rest/v1/`, {
          method: "GET",
          headers: {
            "apikey": apiKey,
            "Authorization": `Bearer ${apiKey}`,
          },
        });

        if (!response.ok) {
          throw new Error(`Failed to fetch tables: ${response.status}`);
        }

        const data = await response.json();

        // PostgREST returns OpenAPI spec with table definitions
        const tables = data.definitions ? Object.keys(data.definitions) : [];

        return tables.map(table => ({
          name: table,
          value: table,
          description: `Table: ${table}`,
        }));

      } catch (error) {
        this.logger.error("Failed to load tables", { error });
        return [
          {
            name: "Error loading tables",
            value: "",
            description: error.message,
          },
        ];
      }
    },

    /**
     * Get columns for a table
     */
    async getColumnsForMap() {
      const table = await this.getNodeParameter("table");

      if (!table) {
        return [];
      }

      let host, apiKey;

      try {
        let credentials;

        // Try supabaseApi first
        try {
          credentials = await this.getCredentials("supabaseApi");
          if (credentials && credentials.host) {
            host = credentials.host.replace(/\/$/, "");
            apiKey = credentials.apiKey;
          }
        } catch (e) {
          // Try legacy supabase credentials
          credentials = await this.getCredentials("supabase");
          if (credentials && credentials.host) {
            host = credentials.host.replace(/\/$/, "");
            apiKey = credentials.serviceRole;
          }
        }

        if (!host || !apiKey) {
          return [];
        }
      } catch (error) {
        this.logger.error("Failed to get credentials", { error });
        return [];
      }

      try {
        const fetch = require("node-fetch");

        // Get table schema via PostgREST
        const response = await fetch(`${host}/rest/v1/`, {
          method: "GET",
          headers: {
            "apikey": apiKey,
            "Authorization": `Bearer ${apiKey}`,
          },
        });

        if (!response.ok) {
          throw new Error(`Failed to fetch schema: ${response.status}`);
        }

        const data = await response.json();

        // Get columns from OpenAPI definition
        const tableDefinition = data.definitions?.[table];
        if (!tableDefinition || !tableDefinition.properties) {
          return [];
        }

        const columns = Object.entries(tableDefinition.properties).map(([name, schema]) => {
          const typeInfo = [];

          if (schema.type) {
            typeInfo.push(schema.type);
          }
          if (schema.format) {
            typeInfo.push(`(${schema.format})`);
          }
          if (schema.maxLength) {
            typeInfo.push(`max: ${schema.maxLength}`);
          }

          return {
            name,
            value: name,
            displayName: name,
            description: typeInfo.join(" ") || "column",
            type: "expression",
            placeholder: `Enter value for ${name}...`,
          };
        });

        return columns;

      } catch (error) {
        this.logger.error("Failed to load columns", { error });
        return [];
      }
    },
  },
};

module.exports = SupabaseNode;
