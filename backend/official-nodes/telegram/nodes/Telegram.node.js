/**
 * Telegram Message Node
 *
 * Send messages via Telegram Bot API.
 * Supports text, media, polls, locations, contacts, and more.
 *
 * Features:
 * - Send text messages with Markdown/HTML formatting
 * - Send photos, documents, audio, video, animations
 * - Send polls and quizzes
 * - Send locations and venues
 * - Send contacts
 * - Edit and delete messages
 * - Pin/unpin messages
 * - Inline keyboards and reply keyboards
 * - Template expressions ({{json.field}})
 */
const { parameter } = require("@nodedrop/node-sdk");

const TelegramMessageNode = {
  category: "action",
  displayName: "Telegram Message",
  name: "telegram-message",
  group: ["communication", "telegram"],
  version: 1,
  description: "Send messages via Telegram Bot API",
  ai: {
    description: "Send messages via Telegram Bot API including text, media, polls, and interactive keyboards.",
    useCases: [
      "Send notification to channel",
      "Share document with user",
      "Create poll in group",
      "Send location to user"
    ],
    tags: ["telegram", "message", "chat", "notification", "bot"],
    rules: [
      "Use chat_id for users/groups/channels",
      "Markdown and HTML formatting supported"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Telegram Message",
    operation: "sendMessage",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "telegram",
      displayName: "Telegram Bot API",
      required: true,
    },
  ],
  ...require("../properties/Telegram"),

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    try {
      const credentials = await this.getCredentials("telegram");

      if (!credentials?.botToken) {
        throw new Error("Telegram Bot credentials are required.");
      }

      const baseUrl = `https://api.telegram.org/bot${credentials.botToken}`;
      const timeout = options.timeout || 30000;

      const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

      for (const item of itemsToProcess) {
        try {
          let result;

          switch (operation) {
            case "sendMessage":
              result = await this.sendMessage(item, baseUrl, timeout);
              break;
            case "sendPhoto":
              result = await this.sendMedia(item, "sendPhoto", "photo", baseUrl, timeout);
              break;
            case "sendDocument":
              result = await this.sendMedia(item, "sendDocument", "document", baseUrl, timeout);
              break;
            case "sendAudio":
              result = await this.sendMedia(item, "sendAudio", "audio", baseUrl, timeout);
              break;
            case "sendVideo":
              result = await this.sendMedia(item, "sendVideo", "video", baseUrl, timeout);
              break;
            case "sendAnimation":
              result = await this.sendMedia(item, "sendAnimation", "animation", baseUrl, timeout);
              break;
            case "sendVoice":
              result = await this.sendMedia(item, "sendVoice", "voice", baseUrl, timeout);
              break;
            case "sendLocation":
              result = await this.sendLocation(item, baseUrl, timeout);
              break;
            case "sendVenue":
              result = await this.sendVenue(item, baseUrl, timeout);
              break;
            case "sendContact":
              result = await this.sendContact(item, baseUrl, timeout);
              break;
            case "sendPoll":
              result = await this.sendPoll(item, baseUrl, timeout);
              break;
            case "editMessage":
              result = await this.editMessage(item, baseUrl, timeout);
              break;
            case "deleteMessage":
              result = await this.deleteMessage(item, baseUrl, timeout);
              break;
            case "pinMessage":
              result = await this.pinMessage(item, baseUrl, timeout);
              break;
            case "unpinMessage":
              result = await this.unpinMessage(item, baseUrl, timeout);
              break;
            case "forwardMessage":
              result = await this.forwardMessage(item, baseUrl, timeout);
              break;
            case "sendChatAction":
              result = await this.sendChatAction(item, baseUrl, timeout);
              break;
            default:
              throw new Error(`Unknown operation: ${operation}`);
          }

          results.push({ json: result });
        } catch (error) {
          if (this.settings?.continueOnFail) {
            results.push({ json: { success: false, error: error.message, operation } });
          } else {
            throw error;
          }
        }
      }

      return [{ main: results }];
    } catch (error) {
      this.logger.error("Telegram Message Node Error:", { operation, error: error.message });
      throw error;
    }
  },
  ...require("../operations/messages"),
  ...require("../operations/media"),
  ...require("../transport/client"),

  resolveValue(value, data) {
    if (typeof value !== "string") return value;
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

module.exports = TelegramMessageNode;
