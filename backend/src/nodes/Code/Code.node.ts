import { runIsolated } from "../../services/execution/CodeRunner";
import {
    NodeDefinition,
    NodeInputData,
    NodeOutputData,
} from "../../types/node.types";

export const CodeNode: NodeDefinition = {
  displayName: "Code",
  name: "code",
  group: ["transform"],
  version: 2,
  description: "Execute JavaScript or Python code to process data",
  ai: {
    description: "The most powerful node. Executes custom JavaScript or Python code. Use this ONLY when other nodes cannot achieve the desired transformation.",
    useCases: [
      "Complex data transformation",
      "Math calculations",
      "Custom logic not available in other nodes"
    ],
    tags: ["code", "script", "javascript", "python", "custom"],
    rules: [
      "Use 'items' variable to access input data",
      "Must return an array of objects",
      "Avoid using external libraries unless they are built-in"
    ],
    complexityScore: 8
  },
  icon: "lucide:code",
  color: "#FF6B6B",
  defaults: {
    language: "javascript",
    code: "",
  },
  inputs: ["main"],
  outputs: ["main"],
  properties: [
    {
      displayName: "Language",
      name: "language",
      type: "options",
      required: true,
      default: "javascript",
      options: [
        {
          name: "JavaScript",
          value: "javascript",
          description: "Execute JavaScript code",
        },
        {
          name: "Python",
          value: "python",
          description: "Execute Python code",
        },
      ],
      description: "Choose the programming language to execute",
    },
    {
      displayName: "Code",
      name: "code",
      type: "custom",
      required: true,
      default: `// Access input data via 'items' variable
// Each item is available as items[0], items[1], etc.
// Return an array of items to output

// Example: Add a new field to each item
const results = items.map(item => ({
  ...item,
  processedAt: new Date().toISOString(),
  customField: 'Hello from Code node!'
}));

return results;`,
      description:
        "The code to execute. Access input items via 'items' variable and return the results.",
      component: "CodeEditor",
      componentProps: {
        language: "javascript",
      },
      displayOptions: {
        show: {
          language: ["javascript"],
        },
      },
    },
    {
      displayName: "Code",
      name: "code",
      type: "custom",
      required: true,
      default: `# Access input data via 'items' variable
# Each item is a dictionary with the data
# Return a list of dictionaries to output

# Example: Add a new field to each item
import json
from datetime import datetime

results = []
for item in items:
    item['processedAt'] = datetime.now().isoformat()
    item['customField'] = 'Hello from Code node!'
    results.append(item)

# Output must be JSON
print(json.dumps(results))`,
      description:
        "The Python code to execute. Access input items via 'items' variable and print JSON results.",
      component: "CodeEditor",
      componentProps: {
        language: "python",
      },
      displayOptions: {
        show: {
          language: ["python"],
        },
      },
    },
    {
      displayName: "Timeout (ms)",
      name: "timeout",
      type: "number",
      default: 30000,
      description: "Maximum time in milliseconds for code execution",
    },
    {
      displayName: "Continue On Fail",
      name: "continueOnFail",
      type: "boolean",
      default: false,
      description: "Continue workflow execution even if code execution fails",
    },
  ],
  execute: async function (
    inputData: NodeInputData
  ): Promise<NodeOutputData[]> {
    const language = (await this.getNodeParameter("language")) as string;
    const code = (await this.getNodeParameter("code")) as string;
    const timeout = (await this.getNodeParameter("timeout")) as number;
    const continueOnFail = (await this.getNodeParameter(
      "continueOnFail"
    )) as boolean;

    // Get and normalize input items
    let items = inputData.main || [];
    if (items.length === 1 && items[0] && Array.isArray(items[0])) {
      items = items[0];
    }

    // Extract JSON data from items
    const processedItems = items.map((item: any) => {
      if (item && typeof item === "object" && "json" in item) {
        return item.json;
      }
      return item;
    });

    try {
      const output = await runIsolated({ language, code, items: processedItems, timeout }, this);
      const results = Array.isArray(output) ? output : [output];

      // Wrap results in the expected format
      const outputItems = results.map((item) => ({ json: item }));

      return [{ main: outputItems }];
    } catch (error) {
      if (continueOnFail) {
        this.logger?.error("Code execution failed", error);
        return [
          {
            main: [
              {
                json: {
                  error: true,
                  message:
                    error instanceof Error ? error.message : "Unknown error",
                },
              },
            ],
          },
        ];
      }
      throw error;
    }
  },
};
