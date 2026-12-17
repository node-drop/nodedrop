/**
 * Google Sheets Node
 *
 * Read, write, and manage Google Sheets data.
 * Supports multiple operations including:
 * - Read data from sheets
 * - Write/append data to sheets
 * - Update cells
 * - Clear ranges
 * - Create/delete sheets
 *
 * Features:
 * - Template expressions ({{json.field}})
 * - Batch operations
 * - Automatic retry logic
 * - Rich error handling
 * - Uses global Google OAuth2 credentials (shared with Google Drive)
 */
const { parameter } = require("@nodedrop/node-sdk");
const { google } = require("googleapis");

const GoogleSheetsNode = {
  category: "action",
  displayName: "Google Sheets",
  name: "google-sheets",
  group: ["data", "google"],
  version: 1,
  description: "Read, write, and manage Google Sheets data",
  ai: {
    description: "Read, write, append, update, clear, and manage Google Sheets data. Create spreadsheets, manage sheets, export results, log information.",
    useCases: [
      "Add new lead row",
      "Read configuration sheet",
      "Update inventory count",
      "Send API data to spreadsheet",
      "Export workflow results to Google Sheets",
      "Log data to spreadsheet",
      "Append rows to sheet",
      "Save data to Google Sheets",
      "Write results to spreadsheet",
      "Clear old data from sheet",
      "Create new spreadsheet for report",
      "Add new sheet tab for monthly data",
      "Delete unused sheet tabs",
      "Get list of sheets in spreadsheet",
      "Update specific cells in sheet",
      "Clear range before writing new data",
      "Create spreadsheet and add data"
    ],
    tags: ["google", "sheets", "spreadsheet", "data", "export", "send", "write", "append", "destination", "save", "log", "output", "store", "read", "update", "clear", "create", "delete"],
    rules: [
      "Use First Row as Headers",
      "Respect Rate Limits",
      "Use 'append' to add rows without overwriting",
      "Use 'update' for specific cell changes",
      "Use 'clear' before 'write' to replace all data"
    ],
    recommendations: {
      connectsAfter: ["http-request", "ai-agent", "code", "transform", "set", "json"],
      neverConnectTo: ["manual-trigger", "schedule-trigger", "webhook"]
    },
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Google Sheets",
    operation: "read",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "googleOAuth2",
      displayName: "Google Sheets Account",
      required: false,
      properties: [
        {
          name: "services",
          value: "sheets",
        },
      ],
    },
  ],
  ...require("../properties/GoogleSheets"),

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    try {
      // Get credentials - use global googleOAuth2 like Google Drive does
      let credentials = null;
      let credentialType = null;

      try {
        credentials = await this.getCredentials("googleOAuth2");
        if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
          credentialType = "oauth2";
        }
      } catch (error) {
        // OAuth2 not available
      }

      if (!credentials || !credentialType) {
        throw new Error("Google Sheets credentials are required. Please configure Google OAuth2 credentials.");
      }

      // Create auth using global googleOAuth2 credentials
      let auth;
      if (credentialType === "oauth2") {
        auth = new google.auth.OAuth2(
          credentials.clientId,
          credentials.clientSecret
        );
        auth.setCredentials({
          access_token: credentials.accessToken,
          refresh_token: credentials.refreshToken,
        });
      } else {
        throw new Error("Invalid credential type");
      }

      // Initialize Sheets API client
      const sheetsClient = google.sheets({ version: "v4", auth });

      // Configure retry settings
      const maxRetries = options.maxRetries !== undefined ? options.maxRetries : 3;
      const retryDelay = options.retryDelay || 1000;
      const timeout = options.timeout || 30000;

      // Process each input item
      const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

      for (const item of itemsToProcess) {
        try {
          let result;

          switch (operation) {
            case "read":
              result = await this.readSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "write":
              result = await this.writeSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "append":
              result = await this.appendSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "update":
              result = await this.updateSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "clear":
              result = await this.clearSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "createSheet":
              result = await this.createSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "deleteSheet":
              result = await this.deleteSheet(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "getSheetInfo":
              result = await this.getSheetInfo(item, sheetsClient, maxRetries, retryDelay);
              break;
            case "create":
              result = await this.createSpreadsheet(item, sheetsClient, maxRetries, retryDelay);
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
      this.logger.error("Google Sheets Node Error:", {
        operation,
        error: error.message,
      });
      throw error;
    }
  },
  ...require("../transport/client"),
  ...require("../operations/sheets"),
  ...require("../operations/values"),
  ...require("../operations/mapping"),

  /**
   * Resolve template expressions in values
   */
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
  ...require("../operations/options"),
};

module.exports = GoogleSheetsNode;
