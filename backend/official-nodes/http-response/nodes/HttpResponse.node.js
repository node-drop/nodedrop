const HttpResponseNode = {
  displayName: "HTTP Response",
  name: "httpResponse",
  group: ["output"],
  version: 1,
  description: "Send HTTP response with custom status code, headers, and body for REST API endpoints",
  icon: "message-square-reply",
  color: "#4CAF50",
  defaults: {
    name: "HTTP Response",
  },
  inputs: ["main"],
  outputs: [],
  properties: [
    {
      displayName: "Response Mode",
      name: "responseMode",
      type: "options",
      default: "responseData",
      required: true,
      options: [
        {
          name: "Using Fields Below",
          value: "responseData",
          description: "Define response using the fields below",
        },
        {
          name: "Using Input Data",
          value: "inputData",
          description: "Use data from previous node as response body",
        },
      ],
      description: "How to construct the HTTP response",
    },
    {
      displayName: "Status Code",
      name: "statusCode",
      type: "options",
      default: 200,
      required: true,
      options: [
        // Success responses
        { name: "200 OK", value: 200 },
        { name: "201 Created", value: 201 },
        { name: "202 Accepted", value: 202 },
        { name: "204 No Content", value: 204 },
        // Redirection
        { name: "301 Moved Permanently", value: 301 },
        { name: "302 Found", value: 302 },
        { name: "304 Not Modified", value: 304 },
        // Client errors
        { name: "400 Bad Request", value: 400 },
        { name: "401 Unauthorized", value: 401 },
        { name: "403 Forbidden", value: 403 },
        { name: "404 Not Found", value: 404 },
        { name: "405 Method Not Allowed", value: 405 },
        { name: "409 Conflict", value: 409 },
        { name: "422 Unprocessable Entity", value: 422 },
        { name: "429 Too Many Requests", value: 429 },
        // Server errors
        { name: "500 Internal Server Error", value: 500 },
        { name: "502 Bad Gateway", value: 502 },
        { name: "503 Service Unavailable", value: 503 },
        { name: "Custom", value: "custom" },
      ],
      description: "HTTP status code to return",
    },
    {
      displayName: "Custom Status Code",
      name: "customStatusCode",
      type: "number",
      default: 200,
      displayOptions: {
        show: {
          statusCode: ["custom"],
        },
      },
      description: "Custom HTTP status code (100-599)",
      placeholder: "200",
    },
    {
      displayName: "Response Body",
      name: "responseBody",
      type: "json",
      default: '{"success": true, "message": "Request processed successfully"}',
      displayOptions: {
        show: {
          responseMode: ["responseData"],
        },
      },
      description: "Response body as JSON",
      typeOptions: {
        rows: 10,
      },
    },
    {
      displayName: "Property to Return",
      name: "propertyName",
      type: "string",
      default: "",
      displayOptions: {
        show: {
          responseMode: ["inputData"],
        },
      },
      description: 'Specific property to return from input data (e.g., "data.users" or "items[0]"). Leave empty to return all data.',
      placeholder: "data.result",
    },
    {
      displayName: "Filter Fields",
      name: "filterFields",
      type: "boolean",
      default: false,
      displayOptions: {
        show: {
          responseMode: ["inputData"],
        },
      },
      description: "Whether to filter specific fields from the response",
    },
    {
      displayName: "Fields to Include",
      name: "fieldsToInclude",
      type: "string",
      default: "",
      displayOptions: {
        show: {
          responseMode: ["inputData"],
          filterFields: [true],
        },
      },
      description: 'Comma-separated list of fields to include (e.g., "id,name,email"). Supports dot notation for nested fields.',
      placeholder: "id,name,email",
    },
    {
      displayName: "Body Format",
      name: "bodyFormat",
      type: "options",
      default: "json",
      displayOptions: {
        show: {
          responseMode: ["inputData"],
        },
      },
      options: [
        { name: "JSON", value: "json" },
        { name: "Text", value: "text" },
        { name: "HTML", value: "html" },
        { name: "XML", value: "xml" },
      ],
      description: "Format of the response body",
    },
    {
      displayName: "Put Response Headers",
      name: "putResponseHeaders",
      type: "boolean",
      default: false,
      description: "Whether to include custom response headers",
    },
    {
      displayName: "Response Headers",
      name: "responseHeaders",
      type: "json",
      default: '{}',
      displayOptions: {
        show: {
          putResponseHeaders: [true],
        },
      },
      description: "Custom headers to include in the response (as JSON object)",
      placeholder: '{"X-Custom-Header": "value"}',
      typeOptions: {
        rows: 5,
      },
    },
    {
      displayName: "Enable CORS",
      name: "enableCors",
      type: "boolean",
      default: true,
      description: "Enable CORS headers for cross-origin requests",
    },
    {
      displayName: "CORS Origin",
      name: "corsOrigin",
      type: "string",
      default: "*",
      displayOptions: {
        show: {
          enableCors: [true],
        },
      },
      description: "Allowed origin for CORS (use * for all origins)",
      placeholder: "*",
    },
    {
      displayName: "CORS Methods",
      name: "corsMethods",
      type: "string",
      default: "GET, POST, PUT, DELETE, PATCH, OPTIONS",
      displayOptions: {
        show: {
          enableCors: [true],
        },
      },
      description: "Allowed HTTP methods for CORS",
    },
    {
      displayName: "CORS Headers",
      name: "corsHeaders",
      type: "string",
      default: "Content-Type, Authorization",
      displayOptions: {
        show: {
          enableCors: [true],
        },
      },
      description: "Allowed headers for CORS",
    },
    {
      displayName: "Set Cookies",
      name: "setCookies",
      type: "json",
      default: "[]",
      description: "Cookies to set (array of cookie objects)",
      placeholder: '[{"name": "session", "value": "abc123", "maxAge": 3600}]',
      typeOptions: {
        rows: 5,
      },
    },
  ],

  execute: async function (inputData) {
    /**
     * Extract property from object using dot notation or array notation
     * Examples: "data.result", "items[0]", "user.profile.email"
     */
    const extractProperty = (obj, path) => {
      if (!path || !obj) return obj;

      try {
        const keys = path.split('.');
        let result = obj;

        for (const key of keys) {
          // Handle array notation: items[0]
          const arrayMatch = key.match(/^(\w+)\[(\d+)\]$/);
          if (arrayMatch) {
            const [, arrayKey, index] = arrayMatch;
            result = result[arrayKey]?.[parseInt(index)];
          } else {
            result = result[key];
          }

          if (result === undefined) return obj; // Return original if path not found
        }

        return result;
      } catch (error) {
        this.logger.warn("Error extracting property, returning original object", {
          error: error.message,
          path
        });
        return obj;
      }
    };

    /**
     * Filter object to include only specified fields
     * Supports nested fields with dot notation
     */
    const filterObjectFields = (data, fields) => {
      if (!data || !fields || fields.length === 0) return data;

      // If data is an array, filter each item
      if (Array.isArray(data)) {
        return data.map(item => filterObjectFields(item, fields));
      }

      // If data is not an object, return as is
      if (typeof data !== 'object' || data === null) {
        return data;
      }

      const filtered = {};

      for (const field of fields) {
        // Handle nested fields (e.g., "user.name")
        if (field.includes('.')) {
          const parts = field.split('.');
          const firstKey = parts[0];

          if (data[firstKey] !== undefined) {
            if (!filtered[firstKey]) {
              filtered[firstKey] = {};
            }

            // Recursively get nested value
            let value = data[firstKey];
            for (let i = 1; i < parts.length; i++) {
              value = value?.[parts[i]];
            }

            // Set nested value
            let target = filtered[firstKey];
            for (let i = 1; i < parts.length - 1; i++) {
              if (!target[parts[i]]) {
                target[parts[i]] = {};
              }
              target = target[parts[i]];
            }
            target[parts[parts.length - 1]] = value;
          }
        } else {
          // Simple field
          if (data[field] !== undefined) {
            filtered[field] = data[field];
          }
        }
      }

      return filtered;
    };

    // Ensure items is always an array
    let items = [];
    if (inputData?.main?.[0]) {
      items = Array.isArray(inputData.main[0]) ? inputData.main[0] : [inputData.main[0]];
    }

    try {
      // Get parameters
      const responseMode = await this.getNodeParameter("responseMode");
      let statusCode = await this.getNodeParameter("statusCode");

      // Handle custom status code
      if (statusCode === "custom") {
        statusCode = await this.getNodeParameter("customStatusCode");
      }

      // Validate status code
      if (statusCode < 100 || statusCode > 599) {
        throw new Error("Status code must be between 100 and 599");
      }

      // Get response body
      let responseBody;
      let contentType = "application/json";

      if (responseMode === "responseData") {
        const bodyStr = await this.getNodeParameter("responseBody");
        try {
          responseBody = typeof bodyStr === "string" ? JSON.parse(bodyStr) : bodyStr;
        } catch (e) {
          throw new Error(`Invalid JSON in response body: ${e.message}`);
        }
      } else {
        // Use input data as response
        const bodyFormat = await this.getNodeParameter("bodyFormat");
        const propertyName = await this.getNodeParameter("propertyName");
        const filterFields = await this.getNodeParameter("filterFields");

        if (items.length === 0) {
          responseBody = { message: "No data" };
        } else if (items.length === 1) {
          responseBody = items[0].json;
        } else {
          responseBody = items.map(item => item.json);
        }

        // Extract specific property if specified
        if (propertyName && propertyName.trim()) {
          this.logger.info("Extracting property", {
            propertyName: propertyName.trim(),
            beforeType: Array.isArray(responseBody) ? 'array' : typeof responseBody
          });
          responseBody = extractProperty(responseBody, propertyName.trim());
          this.logger.info("Property extracted", {
            afterType: Array.isArray(responseBody) ? 'array' : typeof responseBody
          });
        }

        // Filter fields if enabled
        if (filterFields) {
          const fieldsToInclude = await this.getNodeParameter("fieldsToInclude");

          let fields = [];
          if (fieldsToInclude && fieldsToInclude.trim()) {
            fields = fieldsToInclude.split(',').map(f => f.trim()).filter(f => f);
          }

          this.logger.info("Filter fields enabled", {
            fieldsCount: fields.length,
            fields
          });

          // Only filter if we have valid fields
          if (fields.length > 0) {
            this.logger.info("Filtering fields", {
              fields,
              beforeKeys: Array.isArray(responseBody)
                ? (responseBody[0] ? Object.keys(responseBody[0]) : [])
                : Object.keys(responseBody || {})
            });

            responseBody = filterObjectFields(responseBody, fields);

            this.logger.info("Fields filtered", {
              afterKeys: Array.isArray(responseBody)
                ? (responseBody[0] ? Object.keys(responseBody[0]) : [])
                : Object.keys(responseBody || {})
            });
          } else {
            this.logger.info("No fields specified, returning all data");
          }
        }

        // Set content type based on format
        switch (bodyFormat) {
          case "text":
            contentType = "text/plain";
            responseBody = typeof responseBody === "string"
              ? responseBody
              : JSON.stringify(responseBody);
            break;
          case "html":
            contentType = "text/html";
            responseBody = typeof responseBody === "string"
              ? responseBody
              : JSON.stringify(responseBody);
            break;
          case "xml":
            contentType = "application/xml";
            responseBody = typeof responseBody === "string"
              ? responseBody
              : JSON.stringify(responseBody);
            break;
          default:
            contentType = "application/json";
        }
      }

      // Get custom headers if enabled
      const putResponseHeaders = await this.getNodeParameter("putResponseHeaders");
      let customHeaders = {};

      if (putResponseHeaders) {
        const headersStr = await this.getNodeParameter("responseHeaders");
        try {
          customHeaders = typeof headersStr === "string" ? JSON.parse(headersStr) : headersStr;
        } catch (e) {
          throw new Error(`Invalid JSON in response headers: ${e.message}`);
        }
      }

      // Build response headers
      const headers = {
        "Content-Type": contentType,
        ...customHeaders,
      };

      // Add CORS headers if enabled
      const enableCors = await this.getNodeParameter("enableCors");
      if (enableCors) {
        const corsOrigin = await this.getNodeParameter("corsOrigin");
        const corsMethods = await this.getNodeParameter("corsMethods");
        const corsHeaders = await this.getNodeParameter("corsHeaders");

        headers["Access-Control-Allow-Origin"] = corsOrigin;
        headers["Access-Control-Allow-Methods"] = corsMethods;
        headers["Access-Control-Allow-Headers"] = corsHeaders;
        headers["Access-Control-Allow-Credentials"] = "true";
      }

      // Get cookies
      const cookiesStr = await this.getNodeParameter("setCookies");
      let cookies = [];
      try {
        cookies = typeof cookiesStr === "string" ? JSON.parse(cookiesStr) : cookiesStr;
      } catch (e) {
        this.logger.warn("Invalid JSON in cookies, ignoring", { error: e.message });
      }

      // Store response data in execution context for webhook to use
      const responseData = {
        statusCode,
        headers,
        body: responseBody,
        cookies: Array.isArray(cookies) ? cookies : [],
      };

      this.logger.info("HTTP Response prepared", {
        statusCode,
        contentType,
        corsEnabled: enableCors,
        cookieCount: responseData.cookies.length,
      });

      // Return the response data - the webhook handler will use this
      // Store full response data in a special property for webhook handler
      // But show clean body in the output for better UI experience
      return [{
        main: [{
          json: responseBody, // Show clean body in UI
          // Store full HTTP response data in binary/metadata for webhook handler
          binary: {},
          pairedItem: { item: 0 },
          // Add the full response data as hidden metadata
          _httpResponseData: {
            ...responseData,
            _httpResponse: true,
          }
        }]
      }];
    } catch (error) {
      this.logger.error("HTTP Response error", {
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  },
};

module.exports = HttpResponseNode;
