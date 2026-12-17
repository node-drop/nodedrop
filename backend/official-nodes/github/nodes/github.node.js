/**
 * GitHub Node
 *
 * Interact with GitHub repositories, issues, pull requests, and more.
 * Supports creating issues, managing PRs, creating releases, and repository operations.
 *
 * Features:
 * - Create, update, and close issues
 * - Create, update, and merge pull requests
 * - Create releases and tags
 * - List repositories, issues, and PRs
 * - Add comments and reactions
 * - Manage repository settings
 * - Template expressions for dynamic content
 * - Automatic retry logic for rate limits
 * - Rich error handling
 */
const { parameter } = require("@nodedrop/node-sdk");

const GitHubNode = {
  category: "action",
  displayName: "GitHub",
  name: "github",
  group: ["communication", "github", "development"],
  version: 1,
  description: "Interact with GitHub repositories, issues, PRs, and releases",
  ai: {
    description: "Interact with GitHub repositories, issues, PRs, and releases.",
    useCases: [
      "Create issue on bug report",
      "List PRs for review",
      "Get file content"
    ],
    tags: ["github", "git", "version control", "developer"],
    rules: [
      "Use PAT for authentication",
      "Handle rate limits for bulk operations"
    ],
    complexityScore: 3
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "GitHub",
    operation: "createIssue",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "github",
      displayName: "GitHub",
      required: true,
    },
  ],
  ...require("../properties/github"),

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    try {
      const credentials = await this.getCredentials("github");
      if (!credentials || !credentials.accessToken) {
        throw new Error("GitHub credentials are required. Please configure GitHub credentials.");
      }

      const maxRetries = options.maxRetries !== undefined ? options.maxRetries : 3;
      const retryDelay = options.retryDelay || 1000;
      const timeout = options.timeout || 30000;

      const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

      for (const item of itemsToProcess) {
        try {
          let result;

          switch (operation) {
            case "createIssue":
              result = await this.createIssue(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "updateIssue":
              result = await this.updateIssue(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "closeIssue":
              result = await this.closeIssue(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "createPR":
              result = await this.createPR(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "updatePR":
              result = await this.updatePR(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "mergePR":
              result = await this.mergePR(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "createRelease":
              result = await this.createRelease(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "listIssues":
              result = await this.listIssues(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "listPRs":
              result = await this.listPRs(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "addComment":
              result = await this.addComment(item, credentials, timeout, maxRetries, retryDelay);
              break;
            case "getRepository":
              result = await this.getRepository(item, credentials, timeout, maxRetries, retryDelay);
              break;
            default:
              throw new Error(`Unknown operation: ${operation}`);
          }

          results.push({ json: result });
        } catch (error) {
          if (this.settings?.continueOnFail) {
            results.push({
              json: {
                success: false,
                error: error.message,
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
      this.logger.error("GitHub Node Error:", {
        operation,
        error: error.message,
      });
      throw error;
    }
  },
  ...require("../operations/issues"),
  ...require("../operations/pullRequests"),
  ...require("../operations/repositories"),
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

module.exports = GitHubNode;
