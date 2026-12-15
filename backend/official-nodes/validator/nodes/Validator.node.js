const { parameter } = require("@nodedrop/node-sdk");
const ValidatorNode = {
  displayName: "Validator",
  name: "validator",
  group: ["transform"],
  version: 1,
  description: "Validate data with rules like required fields, data types, email, URL, min/max length, regex patterns",
  ai: {
    description: "Validate data with rules like required fields, data types, email, URL, min/max length, regex patterns.",
    useCases: [
      "Check required fields",
      "Validate email format",
      "Ensure number range"
    ],
    tags: ["validate", "schema", "check", "data", "quality"],
    rules: [
      "Define Rules",
      "Process Invalid Items"
    ],
    complexityScore: 2
  },
  icon: "✓",
  color: "#FF9800",
  defaults: {
    name: "Validator",
  },
  inputs: ["main"],
  outputs: ["valid", "invalid"],
  properties: [
    {
      displayName: "Validation Rules",
      name: "rules",
      type: "collection",
      default: [],
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Rule",
      },
      component: "RepeatingField",
      componentProps: {
        titleField: "field",
        fields: [
          {
            displayName: "Field Name",
            name: "field",
            type: "string",
            default: "",
            required: true,
            placeholder: "email",
            description: "Name of the field to validate (supports nested: user.email)",
            expressionSupport: true,
          },
          {
            displayName: "Required",
            name: "required",
            type: "boolean",
            default: false,
            description: "Field must have a value",
          },
          {
            displayName: "Type",
            name: "type",
            type: "options",
            default: "string",
            options: [
              { name: "String", value: "string" },
              { name: "Number", value: "number" },
              { name: "Integer", value: "integer" },
              { name: "Boolean", value: "boolean" },
              { name: "Array", value: "array" },
              { name: "Object", value: "object" },
              { name: "Email", value: "email" },
              { name: "URL", value: "url" },
              { name: "Date", value: "date" },
              { name: "UUID", value: "uuid" },
              { name: "Phone", value: "phone" },
              { name: "Alphanumeric", value: "alphanumeric" },
            ],
            description: "Expected data type",
          },
          {
            displayName: "Min",
            name: "min",
            type: "number",
            default: undefined,
            placeholder: "0",
            description: "Minimum value/length (optional)",
          },
          {
            displayName: "Max",
            name: "max",
            type: "number",
            default: undefined,
            placeholder: "100",
            description: "Maximum value/length (optional)",
          },
          {
            displayName: "Pattern (Regex)",
            name: "pattern",
            type: "string",
            default: "",
            placeholder: "^[A-Z].*",
            description: "Regular expression pattern (optional)",
          },
          {
            displayName: "Options (Enum)",
            name: "options",
            type: "string",
            default: "",
            placeholder: "admin,user,guest",
            description: "Comma-separated allowed values (optional)",
          },
          {
            displayName: "Custom Error Message",
            name: "message",
            type: "string",
            default: "",
            placeholder: "Please provide a valid email",
            description: "Custom error message (optional)",
            expressionSupport: true,
          },
        ],
      },
      description: "Add validation rules by clicking 'Add Rule'",
    },
    {
      displayName: "Stop on First Error",
      name: "stopOnFirstError",
      type: "boolean",
      default: false,
      description: "Stop validation after the first error is found",
    },
    {
      displayName: "Include Valid Data in Error Output",
      name: "includeValidData",
      type: "boolean",
      default: true,
      description: "Include the original data in error output",
    },
  ],

  execute: async function (inputData) {
    let items = [];
    if (inputData?.main?.[0]) {
      items = Array.isArray(inputData.main[0]) ? inputData.main[0] : [inputData.main[0]];
    }

    this.logger.info("Validator received input", {
      hasInput: !!inputData,
      hasMain: !!inputData?.main,
      mainLength: inputData?.main?.length,
      itemsCount: items.length,
      firstItem: items[0]?.json,
    });

    const validResults = [];
    const invalidResults = [];

    // Get configuration
    const stopOnFirstError = await this.getNodeParameter("stopOnFirstError");
    const includeValidData = await this.getNodeParameter("includeValidData");

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const data = item.json;
      const errors = [];

      // Get rules for this specific item (expressions will be resolved per-item)
      const rulesRaw = await parameter(this, "rules", [], i);
      const rules = Array.isArray(rulesRaw)
        ? rulesRaw.map(item => item.values || item)
        : [];

      if (i === 0) {
        this.logger.info("Validator rules", {
          rulesRawCount: rulesRaw?.length,
          rulesCount: rules.length,
          firstRule: rules[0],
        });
      }

      if (rules.length === 0) {
        this.logger.warn("No validation rules defined");
        validResults.push({ json: data });
        continue;
      }

      // Process rules - convert options string to array
      // Note: expressions in field and message are now automatically resolved by getNodeParameter
      const processedRules = rules.map(rule => ({
        ...rule,
        options: rule.options ? rule.options.split(',').map(o => o.trim()).filter(o => o) : undefined,
      }));

      // Validate each rule
      for (const rule of processedRules) {
        const fieldValue = ValidatorNode.getFieldValue(data, rule.field);
        const error = ValidatorNode.validateField(fieldValue, rule);

        if (error) {
          errors.push(error);
          if (stopOnFirstError) break;
        }
      }

      // Route to appropriate output
      if (errors.length === 0) {
        validResults.push({ json: data });
      } else {
        const errorOutput = {
          valid: false,
          errors: errors,
        };

        if (includeValidData) {
          errorOutput.data = data;
        }

        invalidResults.push({ json: errorOutput });
      }
    }

    this.logger.info("Validation completed", {
      total: items.length,
      valid: validResults.length,
      invalid: invalidResults.length,
    });

    // Return format: array of outputs, each output has 'main' property
    // The output names (valid/invalid) are defined in the outputs array
    return [
      { main: validResults },  // First output (valid)
      { main: invalidResults }, // Second output (invalid)
    ];
  },

  /**
   * Get field value from data object (supports nested fields)
   */
  getFieldValue: function (data, field) {
    if (!field) return undefined;

    // Support nested fields like "user.email"
    const parts = field.split(".");
    let value = data;

    for (const part of parts) {
      if (value === null || value === undefined) {
        return undefined;
      }
      value = value[part];
    }

    return value;
  },

  /**
   * Validate a field against a rule
   */
  validateField: function (value, rule) {
    const { field, type, required, message, min, max, pattern, options, custom } = rule;

    // Check required
    if (required && (value === undefined || value === null || value === "")) {
      return {
        field,
        rule: "required",
        message: message || `${field} is required`,
      };
    }

    // Skip other validations if value is empty and not required
    if (!required && (value === undefined || value === null || value === "")) {
      return null;
    }

    // Type validation
    switch (type) {
      case "string":
        if (typeof value !== "string") {
          return {
            field,
            rule: "type",
            message: message || `${field} must be a string`,
          };
        }
        break;

      case "number":
        if (typeof value !== "number" || isNaN(value)) {
          return {
            field,
            rule: "type",
            message: message || `${field} must be a number`,
          };
        }
        break;

      case "integer":
        if (!Number.isInteger(value)) {
          return {
            field,
            rule: "type",
            message: message || `${field} must be an integer`,
          };
        }
        break;

      case "boolean":
        if (typeof value !== "boolean") {
          return {
            field,
            rule: "type",
            message: message || `${field} must be a boolean`,
          };
        }
        break;

      case "array":
        if (!Array.isArray(value)) {
          return {
            field,
            rule: "type",
            message: message || `${field} must be an array`,
          };
        }
        break;

      case "object":
        if (typeof value !== "object" || Array.isArray(value) || value === null) {
          return {
            field,
            rule: "type",
            message: message || `${field} must be an object`,
          };
        }
        break;

      case "email":
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(String(value))) {
          return {
            field,
            rule: "email",
            message: message || `${field} must be a valid email address`,
          };
        }
        break;

      case "url":
        try {
          new URL(String(value));
        } catch (e) {
          return {
            field,
            rule: "url",
            message: message || `${field} must be a valid URL`,
          };
        }
        break;

      case "date":
        const date = new Date(value);
        if (isNaN(date.getTime())) {
          return {
            field,
            rule: "date",
            message: message || `${field} must be a valid date`,
          };
        }
        break;

      case "uuid":
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (!uuidRegex.test(String(value))) {
          return {
            field,
            rule: "uuid",
            message: message || `${field} must be a valid UUID`,
          };
        }
        break;

      case "phone":
        const phoneRegex = /^\+?[\d\s\-\(\)]+$/;
        if (!phoneRegex.test(String(value))) {
          return {
            field,
            rule: "phone",
            message: message || `${field} must be a valid phone number`,
          };
        }
        break;

      case "alphanumeric":
        const alphanumericRegex = /^[a-zA-Z0-9]+$/;
        if (!alphanumericRegex.test(String(value))) {
          return {
            field,
            rule: "alphanumeric",
            message: message || `${field} must contain only letters and numbers`,
          };
        }
        break;
    }

    // Min/Max validation
    if (min !== undefined) {
      if (typeof value === "string" || Array.isArray(value)) {
        if (value.length < min) {
          return {
            field,
            rule: "min",
            message: message || `${field} must have at least ${min} characters/items`,
          };
        }
      } else if (typeof value === "number") {
        if (value < min) {
          return {
            field,
            rule: "min",
            message: message || `${field} must be at least ${min}`,
          };
        }
      }
    }

    if (max !== undefined) {
      if (typeof value === "string" || Array.isArray(value)) {
        if (value.length > max) {
          return {
            field,
            rule: "max",
            message: message || `${field} must have at most ${max} characters/items`,
          };
        }
      } else if (typeof value === "number") {
        if (value > max) {
          return {
            field,
            rule: "max",
            message: message || `${field} must be at most ${max}`,
          };
        }
      }
    }

    // Pattern validation (regex)
    if (pattern) {
      try {
        const regex = new RegExp(pattern);
        if (!regex.test(String(value))) {
          return {
            field,
            rule: "pattern",
            message: message || `${field} does not match the required pattern`,
          };
        }
      } catch (e) {
        return {
          field,
          rule: "pattern",
          message: `Invalid regex pattern: ${e.message}`,
        };
      }
    }

    // Options validation (enum)
    if (options && Array.isArray(options)) {
      if (!options.includes(value)) {
        return {
          field,
          rule: "options",
          message: message || `${field} must be one of: ${options.join(", ")}`,
        };
      }
    }

    // Custom validation function
    if (custom) {
      try {
        const customFn = new Function("value", custom);
        const result = customFn(value);
        if (result !== true) {
          return {
            field,
            rule: "custom",
            message: message || typeof result === "string" ? result : `${field} failed custom validation`,
          };
        }
      } catch (e) {
        return {
          field,
          rule: "custom",
          message: `Custom validation error: ${e.message}`,
        };
      }
    }

    return null;
  },
};

module.exports = ValidatorNode;
