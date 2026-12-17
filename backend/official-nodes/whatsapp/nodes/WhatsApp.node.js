/**
 * WhatsApp Message Node
 *
 * Send messages via WhatsApp Business Cloud API.
 * Supports text, templates, media, interactive messages, and more.
 *
 * Features:
 * - Send text messages
 * - Send template messages (pre-approved)
 * - Send media (images, documents, audio, video)
 * - Send interactive messages (buttons, lists)
 * - Send location and contacts
 * - Mark messages as read
 * - Template expressions ({{json.field}})
 * - Automatic retry logic for rate limits
 */
const { parameter } = require("@nodedrop/node-sdk");

const WhatsAppMessageNode = {
  category: "action",
  displayName: "WhatsApp Message",
  name: "whatsapp-message",
  group: ["communication", "whatsapp"],
  version: 1,
  description: "Send messages via WhatsApp Business Cloud API",
  ai: {
    description: "Send messages via WhatsApp Business Cloud API including text, templates, media, and interactive messages.",
    useCases: [
      "Send order confirmation to customer",
      "Send appointment reminder template",
      "Share document with client",
      "Send interactive menu with buttons"
    ],
    tags: ["whatsapp", "message", "chat", "notification", "meta"],
    rules: [
      "Use templates for first contact (24-hour rule)",
      "Phone numbers must include country code"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "WhatsApp Message",
    operation: "sendText",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "whatsapp",
      displayName: "WhatsApp Business API",
      required: true,
    },
  ],
  ...require("../properties/WhatsApp"),

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    try {
      // Get credentials
      const credentials = await this.getCredentials("whatsapp");

      if (!credentials || !credentials.accessToken || !credentials.phoneNumberId) {
        throw new Error("WhatsApp credentials are required. Please configure your WhatsApp Business API credentials.");
      }

      const { accessToken, phoneNumberId, apiVersion = "v18.0" } = credentials;
      const baseUrl = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}`;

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
            case "sendText":
              result = await this.sendTextMessage(item, baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendTemplate":
              result = await this.sendTemplateMessage(item, baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendImage":
              result = await this.sendMediaMessage(item, "image", baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendDocument":
              result = await this.sendMediaMessage(item, "document", baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendAudio":
              result = await this.sendMediaMessage(item, "audio", baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendVideo":
              result = await this.sendMediaMessage(item, "video", baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendLocation":
              result = await this.sendLocationMessage(item, baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendButtons":
              result = await this.sendInteractiveButtons(item, baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "sendList":
              result = await this.sendInteractiveList(item, baseUrl, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "markAsRead":
              result = await this.markMessageAsRead(item, baseUrl, accessToken, timeout, maxRetries, retryDelay);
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
      this.logger.error("WhatsApp Message Node Error:", {
        operation,
        error: error.message,
      });
      throw error;
    }
  },
  ...require("../operations/messages"),
  ...require("../operations/media"),
  ...require("../transport/client"),

  /**
   * Format phone number (remove + and spaces)
   */
  formatPhoneNumber(phone) {
    if (!phone) return phone;
    return String(phone).replace(/[\s+\-()]/g, "");
  },

  /**
   * Resolve template expressions in values
   */
  resolveValue(value, data) {
    if (typeof value !== "string") {
      return value;
    }

    // Simple template resolution for {{json.field}} expressions
    return value.replace(/\{\{json\.([^}]+)\}\}/g, (match, path) => {
      const keys = path.split(".");
      let result = data;

      for (const key of keys) {
        if (result && typeof result === "object" && key in result) {
          result = result[key];
        } else {
          return match; // Return original if path not found
        }
      }

      return result !== undefined ? result : match;
    });
  },
};

module.exports = WhatsAppMessageNode;
