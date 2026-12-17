const RequestParserNode = {
  displayName: "Request Parser",
  name: "requestParser",
  group: ["transform"],
  version: 1,
  description: "Parse and extract data from incoming HTTP requests - query params, path params, body, headers",
  icon: "🔍",
  color: "#9C27B0",
  defaults: {
    name: "Request Parser",
  },
  inputs: ["main"],
  outputs: ["main"],
  properties: [
    {
      displayName: "Extract Query Parameters",
      name: "extractQuery",
      type: "boolean",
      default: true,
      description: "Extract query parameters from the URL",
    },
    {
      displayName: "Query Parameters to Extract",
      name: "queryParams",
      type: "string",
      default: "",
      displayOptions: {
        show: {
          extractQuery: [true],
        },
      },
      description: "Comma-separated list of query parameter names to extract (leave empty for all)",
      placeholder: "page, limit, search, filter",
    },
    {
      displayName: "Extract Path Parameters",
      name: "extractPath",
      type: "boolean",
      default: true,
      description: "Extract path parameters from the URL",
    },
    {
      displayName: "Path Pattern",
      name: "pathPattern",
      type: "string",
      default: "",
      displayOptions: {
        show: {
          extractPath: [true],
        },
      },
      description: "URL path pattern with parameters (e.g., /users/:id/posts/:postId)",
      placeholder: "/users/:id/posts/:postId",
    },
    {
      displayName: "Extract Request Body",
      name: "extractBody",
      type: "boolean",
      default: true,
      description: "Extract and parse request body",
    },
    {
      displayName: "Data Source Property",
      name: "dataSourceProperty",
      type: "string",
      default: "body",
      displayOptions: {
        show: {
          extractBody: [true],
        },
      },
      description: "Property name containing the data to extract (e.g., 'body', 'rows', 'data', 'items'). Leave empty to use root object.",
      placeholder: "body",
    },
    {
      displayName: "Body Fields to Extract",
      name: "bodyFields",
      type: "string",
      default: "",
      displayOptions: {
        show: {
          extractBody: [true],
        },
      },
      description: "Comma-separated list of body fields to extract (leave empty for all)",
      placeholder: "name, email, password, age",
    },
    {
      displayName: "Extract Headers",
      name: "extractHeaders",
      type: "boolean",
      default: false,
      description: "Extract HTTP headers",
    },
    {
      displayName: "Headers to Extract",
      name: "headersList",
      type: "string",
      default: "content-type, authorization, user-agent",
      displayOptions: {
        show: {
          extractHeaders: [true],
        },
      },
      description: "Comma-separated list of header names to extract (leave empty for all)",
      placeholder: "content-type, authorization, x-api-key",
    },
    {
      displayName: "Extract Method",
      name: "extractMethod",
      type: "boolean",
      default: true,
      description: "Extract HTTP method (GET, POST, PUT, DELETE, etc.)",
    },
    {
      displayName: "Extract IP Address",
      name: "extractIp",
      type: "boolean",
      default: false,
      description: "Extract client IP address",
    },
    {
      displayName: "Output Format",
      name: "outputFormat",
      type: "options",
      default: "structured",
      options: [
        {
          name: "Structured",
          value: "structured",
          description: "Organize data into separate objects (query, params, body, headers)",
        },
        {
          name: "Flat",
          value: "flat",
          description: "Flatten all extracted data into a single object",
        },
      ],
      description: "How to structure the output data",
    },
    {
      displayName: "Type Conversion",
      name: "typeConversion",
      type: "boolean",
      default: true,
      description: "Automatically convert string values to appropriate types (numbers, booleans)",
    },
    {
      displayName: "Trim Strings",
      name: "trimStrings",
      type: "boolean",
      default: true,
      description: "Remove leading and trailing whitespace from string values",
    },
  ],

  execute: async function (inputData) {
    let items = [];
    if (inputData?.main?.[0]) {
      items = Array.isArray(inputData.main[0]) ? inputData.main[0] : [inputData.main[0]];
    }
    const results = [];

    // Get configuration
    const extractQuery = await this.getNodeParameter("extractQuery");
    const extractPath = await this.getNodeParameter("extractPath");
    const extractBody = await this.getNodeParameter("extractBody");
    const extractHeaders = await this.getNodeParameter("extractHeaders");
    const extractMethod = await this.getNodeParameter("extractMethod");
    const extractIp = await this.getNodeParameter("extractIp");
    const outputFormat = await this.getNodeParameter("outputFormat");
    const typeConversion = await this.getNodeParameter("typeConversion");
    const trimStrings = await this.getNodeParameter("trimStrings");

    // Helper function for processing values
    const processValue = (value) => {
      if (value === null || value === undefined) {
        return value;
      }

      // Trim strings
      if (trimStrings && typeof value === "string") {
        value = value.trim();
      }

      // Type conversion
      if (typeConversion && typeof value === "string") {
        // Convert to number
        if (/^-?\d+$/.test(value)) {
          return parseInt(value, 10);
        }
        if (/^-?\d+\.\d+$/.test(value)) {
          return parseFloat(value);
        }

        // Convert to boolean
        if (value.toLowerCase() === "true") return true;
        if (value.toLowerCase() === "false") return false;

        // Convert null string
        if (value.toLowerCase() === "null") return null;
      }

      return value;
    };

    for (const item of items) {
      try {
        const requestData = item.json;
        const extracted = {};

        // Extract query parameters
        if (extractQuery) {
          const queryParamsStr = await this.getNodeParameter("queryParams");
          const queryParamsList = queryParamsStr
            ? queryParamsStr.split(",").map(p => p.trim()).filter(p => p)
            : [];

          const queryParams = requestData.params || requestData.query || {};

          if (queryParamsList.length > 0) {
            // Extract specific parameters
            extracted.query = {};
            for (const param of queryParamsList) {
              if (queryParams[param] !== undefined) {
                extracted.query[param] = processValue(queryParams[param]);
              }
            }
          } else {
            // Extract all parameters
            extracted.query = {};
            for (const [key, value] of Object.entries(queryParams)) {
              extracted.query[key] = processValue(value);
            }
          }
        }

        // Extract path parameters
        if (extractPath) {
          const pathPattern = await this.getNodeParameter("pathPattern");

          if (pathPattern) {
            const actualPath = requestData.path || requestData.url || "";
            const pathParams = this.extractPathParams(pathPattern, actualPath);

            extracted.params = {};
            for (const [key, value] of Object.entries(pathParams)) {
              extracted.params[key] = processValue(value);
            }
          } else if (requestData.pathParams) {
            // Use pre-extracted path params if available
            extracted.params = requestData.pathParams;
          }
        }

        // Extract request body
        if (extractBody) {
          const bodyFieldsStr = await this.getNodeParameter("bodyFields");
          const bodyFieldsList = bodyFieldsStr
            ? bodyFieldsStr.split(",").map(f => f.trim()).filter(f => f)
            : [];

          const dataSourceProperty = await this.getNodeParameter("dataSourceProperty");

          // Get data from specified property or root
          let bodyData;
          let isArrayData = false;
          let sourcePropertyName = null;

          if (dataSourceProperty && dataSourceProperty.trim()) {
            // Use specified property
            sourcePropertyName = dataSourceProperty.trim();
            bodyData = requestData[sourcePropertyName];
          } else {
            // Use root object
            bodyData = requestData;
          }

          // Check if data is an array
          if (Array.isArray(bodyData)) {
            isArrayData = true;
          } else if (!bodyData || typeof bodyData !== 'object') {
            bodyData = {};
          }

          if (bodyFieldsList.length > 0) {
            // Extract specific fields
            if (isArrayData) {
              // Filter fields from each item in array
              extracted.body = bodyData.map(item => {
                const filtered = {};
                for (const field of bodyFieldsList) {
                  if (item[field] !== undefined) {
                    filtered[field] = processValue(item[field]);
                  }
                }
                return filtered;
              });
            } else {
              // Extract from single object
              extracted.body = {};
              for (const field of bodyFieldsList) {
                if (bodyData[field] !== undefined) {
                  extracted.body[field] = processValue(bodyData[field]);
                }
              }
            }
          } else {
            // Extract all fields
            if (isArrayData) {
              extracted.body = bodyData.map(item => {
                const processed = {};
                for (const [key, value] of Object.entries(item)) {
                  processed[key] = processValue(value);
                }
                return processed;
              });
            } else {
              extracted.body = {};
              for (const [key, value] of Object.entries(bodyData)) {
                extracted.body[key] = processValue(value);
              }
            }
          }

          // Store the source property name for later exclusion
          extracted._sourceProperty = sourcePropertyName;
        }

        // Extract headers
        if (extractHeaders) {
          const headersListStr = await this.getNodeParameter("headersList");
          const headersList = headersListStr
            ? headersListStr.split(",").map(h => h.trim().toLowerCase()).filter(h => h)
            : [];

          const headers = requestData.headers || {};

          if (headersList.length > 0) {
            // Extract specific headers
            extracted.headers = {};
            for (const header of headersList) {
              const headerValue = headers[header] || headers[header.toLowerCase()];
              if (headerValue !== undefined) {
                extracted.headers[header] = headerValue;
              }
            }
          } else {
            // Extract all headers
            extracted.headers = headers;
          }
        }

        // Extract HTTP method
        if (extractMethod) {
          extracted.method = requestData.method || "GET";
        }

        // Extract IP address
        if (extractIp) {
          extracted.ip = requestData.ip ||
                        requestData.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
                        requestData.headers?.["x-real-ip"] ||
                        "unknown";
        }

        // Format output
        let output;

        // Exclude source property if we extracted body from it
        let baseData = { ...requestData };
        if (extracted._sourceProperty && extractBody) {
          delete baseData[extracted._sourceProperty];
        }
        delete extracted._sourceProperty; // Remove internal tracking property

        if (outputFormat === "flat") {
          // Flatten all extracted data
          output = {
            ...baseData,
            ...(extracted.query || {}),
            ...(extracted.params || {}),
          };

          // Handle body - if it's an array, keep it as 'body', don't spread it
          if (extracted.body !== undefined) {
            if (Array.isArray(extracted.body)) {
              output.body = extracted.body;
            } else {
              output = { ...output, ...extracted.body };
            }
          }

          if (extracted.method) output.method = extracted.method;
          if (extracted.ip) output.ip = extracted.ip;
          if (extracted.headers) {
            for (const [key, value] of Object.entries(extracted.headers)) {
              output[`header_${key}`] = value;
            }
          }
        } else {
          // Structured format
          output = {
            ...baseData,
            ...extracted,
          };
        }

        results.push({ json: output });

        this.logger.info("Request parsed successfully", {
          extractedFields: Object.keys(extracted),
          outputFormat,
        });

      } catch (error) {
        this.logger.error("Failed to parse request", { error: error.message });

        // Return original data with error flag
        results.push({
          json: {
            ...item.json,
            _parseError: true,
            _errorMessage: error.message,
          },
        });
      }
    }

    return [{ main: results }];
  },

  /**
   * Process a value with type conversion and trimming
   */
  processValue: function (value, typeConversion, trimStrings) {
    if (value === null || value === undefined) {
      return value;
    }

    // Trim strings
    if (trimStrings && typeof value === "string") {
      value = value.trim();
    }

    // Type conversion
    if (typeConversion && typeof value === "string") {
      // Convert to number
      if (/^-?\d+$/.test(value)) {
        return parseInt(value, 10);
      }
      if (/^-?\d+\.\d+$/.test(value)) {
        return parseFloat(value);
      }

      // Convert to boolean
      if (value.toLowerCase() === "true") return true;
      if (value.toLowerCase() === "false") return false;

      // Convert null string
      if (value.toLowerCase() === "null") return null;
    }

    return value;
  },

  /**
   * Extract path parameters from URL pattern
   */
  extractPathParams: function (pattern, actualPath) {
    const params = {};

    // Convert pattern to regex
    const paramNames = [];
    const regexPattern = pattern.replace(/:([^/]+)/g, (match, paramName) => {
      paramNames.push(paramName);
      return "([^/]+)";
    });

    const regex = new RegExp(`^${regexPattern}$`);
    const match = actualPath.match(regex);

    if (match) {
      paramNames.forEach((name, index) => {
        params[name] = match[index + 1];
      });
    }

    return params;
  },
};

module.exports = RequestParserNode;
