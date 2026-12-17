const { parameter } = require("@nodedrop/node-sdk");
const FilterNode = {
  displayName: "Filter",
  name: "filter",
  group: ["transform"],
  version: 1,
  description: "Filter items based on conditions - route matching and non-matching items to different outputs",
  ai: {
    description: "Filter items based on conditions with support for AND/OR logic, multiple operators, and data type handling.",
    useCases: [
      "Filter items by field value",
      "Route data based on conditions",
      "Split data into matching/non-matching groups",
      "Check for empty or existing values"
    ],
    tags: ["filter", "condition", "route", "split", "match", "compare"],
    rules: [
      "Define filter conditions using conditionRow format: {key, expression, value}",
      "Choose combine mode (AND/OR) for multiple conditions",
      "Matching items go to first output, non-matching to second output",
      "Each condition uses: key (field name), expression (operator), value (compare value)",
      "Supported expressions: equal, notEqual, larger, largerEqual, smaller, smallerEqual, contains, notContains, startsWith, endsWith, isEmpty, isNotEmpty, regex"
    ],
    complexityScore: 2,
    jsonExample: [
      `{"conditions":[{"condition":{"key":"status","expression":"equal","value":"active"}}],"combineMode":"all"}`,
      `{"conditions":[{"condition":{"key":"age","expression":"larger","value":"18"}},{"condition":{"key":"country","expression":"equal","value":"US"}}],"combineMode":"all"}`
    ]
  },
  icon: "lucide:filter",
  color: "#10B981",
  defaults: {
    name: "Filter",
    conditions: [
      {
        values: {
          condition: {
            key: "",
            expression: "equal",
            value: "",
          },
        },
      },
    ],
    combineMode: "all",
  },
  inputs: ["main"],
  outputs: ["true", "false"],
  outputNames: ["Matching", "Not Matching"],
  properties: [
    {
      displayName: "Conditions",
      name: "conditions",
      type: "collection",
      default: [],
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Condition",
      },
      component: "RepeatingField",
      componentProps: {
        compact: true,
        titleField: "condition.key",
        fields: [
          {
            displayName: "Condition",
            name: "condition",
            type: "conditionRow",
            required: true,
            default: {
              key: "",
              expression: "equal",
              value: "",
            },
            description: "Define the condition to evaluate",
            options: [
              { name: "Equal", value: "equal" },
              { name: "Not Equal", value: "notEqual" },
              { name: "Larger", value: "larger" },
              { name: "Larger Equal", value: "largerEqual" },
              { name: "Smaller", value: "smaller" },
              { name: "Smaller Equal", value: "smallerEqual" },
              { name: "Contains", value: "contains" },
              { name: "Not Contains", value: "notContains" },
              { name: "Starts With", value: "startsWith" },
              { name: "Ends With", value: "endsWith" },
              { name: "Is Empty", value: "isEmpty" },
              { name: "Is Not Empty", value: "isNotEmpty" },
              { name: "Regex", value: "regex" },
            ],
            componentProps: {
              keyPlaceholder: "Field name",
              valuePlaceholder: "Compare value",
              expressionPlaceholder: "Select operator",
            },
          },
        ],
      },
      description: "Add filter conditions",
    },
    {
      displayName: "Combine Conditions",
      name: "combineMode",
      type: "options",
      default: "all",
      options: [
        { name: "AND - All conditions must match", value: "all" },
        { name: "OR - Any condition must match", value: "any" },
      ],
      description: "How to combine multiple conditions",
    },
  ],

  execute: async function (inputData) {
    let items = [];
    if (inputData?.main?.[0]) {
      items = Array.isArray(inputData.main[0]) ? inputData.main[0] : [inputData.main[0]];
    }

    this.logger.info("Filter received input", {
      hasInput: !!inputData,
      itemsCount: items.length,
    });

    const matchingResults = [];
    const nonMatchingResults = [];

    const combineMode = await this.getNodeParameter("combineMode");

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const data = item.json;

      // Get conditions for this item
      const conditionsRaw = await parameter(this, "conditions", [], i);
      const conditions = Array.isArray(conditionsRaw)
        ? conditionsRaw.map(c => c.values || c)
        : [];

      if (i === 0) {
        this.logger.info("Filter conditions", {
          conditionsCount: conditions.length,
          combineMode,
          firstCondition: conditions[0],
        });
      }

      // If no conditions, pass all items through matching output
      if (conditions.length === 0) {
        matchingResults.push({ json: data });
        continue;
      }

      // Evaluate all conditions
      const results = conditions.map(cond => {
        const condition = cond.condition || cond;
        return FilterNode.evaluateCondition(data, condition);
      });

      // Combine results based on mode
      let matches;
      if (combineMode === "all") {
        matches = results.every(r => r === true);
      } else {
        matches = results.some(r => r === true);
      }

      if (matches) {
        matchingResults.push({ json: data });
      } else {
        nonMatchingResults.push({ json: data });
      }
    }

    this.logger.info("Filter completed", {
      total: items.length,
      matching: matchingResults.length,
      nonMatching: nonMatchingResults.length,
    });

    return [
      { main: matchingResults },
      { main: nonMatchingResults },
    ];
  },

  /**
   * Get field value from data object (supports nested fields)
   */
  getFieldValue: function (data, field) {
    if (!field) return undefined;

    // Handle template expressions like {{json.fieldName}}
    const templateMatch = field.match(/\{\{json(?:\[\d+\])?\.([\w.[\]]+)\}\}/);
    if (templateMatch) {
      field = templateMatch[1];
    }

    const parts = field.split(".");
    let value = data;

    for (const part of parts) {
      // Handle array notation: items[0]
      const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
      if (arrayMatch) {
        const [, arrayKey, index] = arrayMatch;
        value = value?.[arrayKey]?.[parseInt(index)];
      } else {
        if (value === null || value === undefined) {
          return undefined;
        }
        value = value[part];
      }
    }

    return value;
  },

  /**
   * Evaluate a single condition against data
   */
  evaluateCondition: function (data, condition) {
    const { key, expression, value } = condition;

    const fieldValue = FilterNode.getFieldValue(data, key);
    const val1 = String(fieldValue ?? "");
    const val2 = String(value ?? "");

    switch (expression) {
      case "equal":
        return val1 === val2;

      case "notEqual":
        return val1 !== val2;

      case "larger":
        return Number(fieldValue) > Number(value);

      case "largerEqual":
        return Number(fieldValue) >= Number(value);

      case "smaller":
        return Number(fieldValue) < Number(value);

      case "smallerEqual":
        return Number(fieldValue) <= Number(value);

      case "contains":
        return val1.includes(val2);

      case "notContains":
        return !val1.includes(val2);

      case "startsWith":
        return val1.startsWith(val2);

      case "endsWith":
        return val1.endsWith(val2);

      case "isEmpty":
        return !val1 || val1.trim() === "";

      case "isNotEmpty":
        return !!(val1 && val1.trim() !== "");

      case "regex":
        try {
          const regex = new RegExp(val2);
          return regex.test(val1);
        } catch (e) {
          return false;
        }

      default:
        return false;
    }
  },
};

module.exports = FilterNode;
