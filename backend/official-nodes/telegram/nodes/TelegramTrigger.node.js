const { parameter } = require("@nodedrop/node-sdk");
/**
 * Telegram Trigger Node
 *
 * Triggers workflows when Telegram events occur via webhook.
 * Supports messages, commands, callbacks, inline queries, and more.
 *
 * Features:
 * - Incoming messages (text, media, location, contact, etc.)
 * - Bot commands (/start, /help, custom commands)
 * - Callback queries (inline keyboard button clicks)
 * - Inline queries
 * - Poll answers
 * - Chat member updates
 * - Filters: chat type, user, command, keyword, regex
 */

const crypto = require("crypto");

const TelegramTriggerNode = {
  category: "trigger",
  executionCapability: "trigger",
  displayName: "Telegram Trigger",
  name: "telegram-trigger",
  group: ["trigger", "telegram"],
  triggerType: "webhook",
  version: 1,
  description: "Trigger workflows from Telegram events (messages, commands, callbacks, etc.)",
  ai: {
    description: "Trigger workflows from Telegram bot events including messages, commands, and button clicks.",
    useCases: [
      "Respond to /start command",
      "Process inline keyboard clicks",
      "Handle user messages"
    ],
    tags: ["telegram", "trigger", "webhook", "bot", "realtime"],
    rules: [
      "Set webhook URL via Telegram Bot API",
      "Use filters to handle specific events"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Telegram Trigger",
    eventType: "message",
  },
  inputs: [],
  outputs: ["main"],

  credentials: [
    {
      name: "telegram",
      displayName: "Telegram Bot API",
      required: true,
    },
  ],

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Telegram Bot API credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["telegram"],
    },
    {
      displayName: "Webhook URL",
      name: "webhookUrl",
      type: "custom",
      required: false,
      default: "",
      description: "Set this URL as your bot's webhook using the Telegram Bot API",
      component: "UrlGenerator",
      componentProps: {
        mode: "test",
      },
    },
    {
      displayName: "Event Type",
      name: "eventType",
      type: "options",
      required: true,
      default: "message",
      description: "Type of Telegram event to listen for",
      options: [
        { name: "Message", value: "message", description: "Any incoming message" },
        { name: "Command", value: "command", description: "Bot commands (e.g., /start)" },
        { name: "Callback Query", value: "callback_query", description: "Inline keyboard button clicks" },
        { name: "Inline Query", value: "inline_query", description: "Inline mode queries" },
        { name: "Edited Message", value: "edited_message", description: "When a message is edited" },
        { name: "Channel Post", value: "channel_post", description: "New post in a channel" },
        { name: "Poll Answer", value: "poll_answer", description: "When user answers a poll" },
        { name: "Chat Member", value: "chat_member", description: "Chat member status changes" },
        { name: "My Chat Member", value: "my_chat_member", description: "Bot's chat member status changes" },
        { name: "All Events", value: "all", description: "Trigger on any event" },
      ],
    },

    // Command filter
    {
      displayName: "Commands",
      name: "commands",
      type: "string",
      default: "",
      placeholder: "start, help, settings",
      description: "Commands to listen for (comma-separated, without /). Leave empty for all commands.",
      displayOptions: {
        show: {
          eventType: ["command"],
        },
      },
    },

    // Message type filter
    {
      displayName: "Message Type Filter",
      name: "messageTypeFilter",
      type: "multiOptions",
      default: [],
      description: "Only trigger for specific message types (leave empty for all)",
      options: [
        { name: "Text", value: "text" },
        { name: "Photo", value: "photo" },
        { name: "Video", value: "video" },
        { name: "Audio", value: "audio" },
        { name: "Voice", value: "voice" },
        { name: "Document", value: "document" },
        { name: "Sticker", value: "sticker" },
        { name: "Animation", value: "animation" },
        { name: "Location", value: "location" },
        { name: "Contact", value: "contact" },
        { name: "Poll", value: "poll" },
        { name: "Venue", value: "venue" },
      ],
      displayOptions: {
        show: {
          eventType: ["message", "all"],
        },
      },
    },

    // Chat type filter
    {
      displayName: "Chat Type Filter",
      name: "chatTypeFilter",
      type: "multiOptions",
      default: [],
      description: "Only trigger for specific chat types (leave empty for all)",
      options: [
        { name: "Private", value: "private" },
        { name: "Group", value: "group" },
        { name: "Supergroup", value: "supergroup" },
        { name: "Channel", value: "channel" },
      ],
      displayOptions: {
        show: {
          eventType: ["message", "command", "callback_query", "all"],
        },
      },
    },

    // User filter
    {
      displayName: "User ID Filter",
      name: "userFilter",
      type: "string",
      default: "",
      placeholder: "123456789, 987654321",
      description: "Only trigger for specific user IDs (comma-separated)",
      displayOptions: {
        show: {
          eventType: ["message", "command", "callback_query", "inline_query", "all"],
        },
      },
    },

    // Keyword filter
    {
      displayName: "Keyword Filter",
      name: "keywordFilter",
      type: "string",
      default: "",
      placeholder: "help, order, support",
      description: "Only trigger if message contains these keywords (comma-separated, case-insensitive)",
      displayOptions: {
        show: {
          eventType: ["message", "all"],
        },
      },
    },

    // Pattern filter
    {
      displayName: "Pattern Filter (Regex)",
      name: "patternFilter",
      type: "string",
      default: "",
      placeholder: "^ORDER-\\d+|#\\d{5}",
      description: "Only trigger if message matches this regex pattern",
      displayOptions: {
        show: {
          eventType: ["message", "all"],
        },
      },
    },

    // Callback data filter
    {
      displayName: "Callback Data Filter",
      name: "callbackDataFilter",
      type: "string",
      default: "",
      placeholder: "confirm_, cancel_, menu_",
      description: "Only trigger for callback data starting with these prefixes (comma-separated)",
      displayOptions: {
        show: {
          eventType: ["callback_query"],
        },
      },
    },

    // Options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional trigger options",
      options: [
        {
          displayName: "Ignore Bots",
          name: "ignoreBots",
          type: "boolean",
          default: true,
          description: "Ignore messages from other bots",
        },
        {
          displayName: "Auto Answer Callback",
          name: "autoAnswerCallback",
          type: "boolean",
          default: true,
          description: "Automatically answer callback queries to remove loading state",
        },
        {
          displayName: "Include Chat Info",
          name: "includeChatInfo",
          type: "boolean",
          default: true,
          description: "Include full chat information in output",
        },
        {
          displayName: "Include User Info",
          name: "includeUserInfo",
          type: "boolean",
          default: true,
          description: "Include full user information in output",
        },
        {
          displayName: "Verify Secret Token",
          name: "verifySecret",
          type: "boolean",
          default: false,
          description: "Verify X-Telegram-Bot-Api-Secret-Token header",
        },
        {
          displayName: "Secret Token",
          name: "secretToken",
          type: "password",
          default: "",
          description: "Secret token set when configuring webhook",
          displayOptions: {
            show: {
              verifySecret: [true],
            },
          },
        },
      ],
    },
  ],

  async execute(inputData) {
    const webhookData = inputData.main?.[0]?.[0] || {};
    const actualData = webhookData.json || webhookData;
    const headers = webhookData.headers || inputData.headers || {};

    // Verify secret token if enabled
    const options = parameter(this, "options", {});
    if (options.verifySecret && options.secretToken) {
      const headerToken = headers["x-telegram-bot-api-secret-token"];
      if (headerToken !== options.secretToken) {
        this.logger.warn("Telegram webhook secret token mismatch");
        return [{ main: [] }];
      }
    }

    const eventType = this.getNodeParameter("eventType");
    const results = [];

    // Determine update type
    const updateTypes = [
      "message", "edited_message", "channel_post", "edited_channel_post",
      "inline_query", "chosen_inline_result", "callback_query",
      "shipping_query", "pre_checkout_query", "poll", "poll_answer",
      "my_chat_member", "chat_member", "chat_join_request"
    ];

    let detectedType = null;
    let eventData = null;

    for (const type of updateTypes) {
      if (actualData[type]) {
        detectedType = type;
        eventData = actualData[type];
        break;
      }
    }

    if (!detectedType || !eventData) {
      this.logger.debug("No recognized event type in webhook payload");
      return [{ main: [] }];
    }

    // Check if event type matches filter
    if (eventType !== "all") {
      if (eventType === "command") {
        // Command is a special case - it's a message with /command
        if (detectedType !== "message" || !this.isCommand(eventData)) {
          return [{ main: [] }];
        }
      } else if (detectedType !== eventType) {
        return [{ main: [] }];
      }
    }

    // Apply filters
    if (!(await this.shouldTrigger(detectedType, eventData))) {
      this.logger.debug("Event filtered out by trigger conditions");
      return [{ main: [] }];
    }

    // Build output
    const output = {
      updateId: actualData.update_id,
      eventType: detectedType,
      ...this.extractEventData(detectedType, eventData),
    };

    // Auto answer callback query
    if (detectedType === "callback_query" && options.autoAnswerCallback) {
      await this.answerCallbackQuery(eventData.id);
    }

    results.push({ json: output });

    this.logger.info(`Telegram trigger processed ${detectedType} event`);
    return [{ main: results }];
  },


  isCommand(message) {
    if (!message.text) return false;
    return message.text.startsWith("/") && message.entities?.some(e => e.type === "bot_command" && e.offset === 0);
  },

  async shouldTrigger(eventType, eventData) {
    const filterEventType = this.getNodeParameter("eventType");
    const options = parameter(this, "options", {});

    // Get user and chat from event
    const user = eventData.from || eventData.user;
    const chat = eventData.chat || eventData.message?.chat;
    const message = eventType === "callback_query" ? eventData.message : eventData;

    // Ignore bots
    if (options.ignoreBots && user?.is_bot) {
      return false;
    }

    // Chat type filter
    const chatTypeFilter = parameter(this, "chatTypeFilter", []);
    if (chatTypeFilter.length > 0 && chat?.type) {
      if (!chatTypeFilter.includes(chat.type)) {
        return false;
      }
    }

    // User filter
    const userFilter = parameter(this, "userFilter", "");
    if (userFilter && user) {
      const allowedUsers = userFilter.split(",").map(u => u.trim()).filter(u => u);
      if (allowedUsers.length > 0 && !allowedUsers.includes(String(user.id))) {
        return false;
      }
    }

    // Command filter
    if (filterEventType === "command" && message?.text) {
      const commands = parameter(this, "commands", "");
      if (commands) {
        const allowedCommands = commands.split(",").map(c => c.trim().toLowerCase()).filter(c => c);
        if (allowedCommands.length > 0) {
          const messageCommand = message.text.split(/\s+/)[0].replace(/^\//, "").split("@")[0].toLowerCase();
          if (!allowedCommands.includes(messageCommand)) {
            return false;
          }
        }
      }
    }

    // Message type filter
    if ((filterEventType === "message" || filterEventType === "all") && eventType === "message") {
      const messageTypeFilter = parameter(this, "messageTypeFilter", []);
      if (messageTypeFilter.length > 0) {
        const msgType = this.getMessageType(message);
        if (!messageTypeFilter.includes(msgType)) {
          return false;
        }
      }
    }

    // Keyword filter
    const keywordFilter = parameter(this, "keywordFilter", "");
    if (keywordFilter && message?.text) {
      const keywords = keywordFilter.split(",").map(k => k.trim().toLowerCase()).filter(k => k);
      if (keywords.length > 0) {
        const text = message.text.toLowerCase();
        if (!keywords.some(keyword => text.includes(keyword))) {
          return false;
        }
      }
    }

    // Pattern filter
    const patternFilter = parameter(this, "patternFilter", "");
    if (patternFilter && message?.text) {
      try {
        const regex = new RegExp(patternFilter, "i");
        if (!regex.test(message.text)) {
          return false;
        }
      } catch (error) {
        this.logger.warn("Invalid regex pattern", { pattern: patternFilter });
      }
    }

    // Callback data filter
    if (eventType === "callback_query") {
      const callbackDataFilter = parameter(this, "callbackDataFilter", "");
      if (callbackDataFilter && eventData.data) {
        const prefixes = callbackDataFilter.split(",").map(p => p.trim()).filter(p => p);
        if (prefixes.length > 0) {
          if (!prefixes.some(prefix => eventData.data.startsWith(prefix))) {
            return false;
          }
        }
      }
    }

    return true;
  },

  getMessageType(message) {
    if (message.text) return "text";
    if (message.photo) return "photo";
    if (message.video) return "video";
    if (message.audio) return "audio";
    if (message.voice) return "voice";
    if (message.document) return "document";
    if (message.sticker) return "sticker";
    if (message.animation) return "animation";
    if (message.location) return "location";
    if (message.contact) return "contact";
    if (message.poll) return "poll";
    if (message.venue) return "venue";
    return "unknown";
  },

  extractEventData(eventType, eventData) {
    const options = parameter(this, "options", {});
    const output = {};

    switch (eventType) {
      case "message":
      case "edited_message":
      case "channel_post":
      case "edited_channel_post":
        output.messageId = eventData.message_id;
        output.date = eventData.date;
        output.messageType = this.getMessageType(eventData);

        if (eventData.text) {
          output.text = eventData.text;
          // Extract command if present
          if (eventData.text.startsWith("/")) {
            const parts = eventData.text.split(/\s+/);
            output.command = parts[0].replace(/^\//, "").split("@")[0];
            output.commandArgs = parts.slice(1).join(" ");
          }
        }
        if (eventData.caption) output.caption = eventData.caption;
        if (eventData.photo) output.photo = eventData.photo[eventData.photo.length - 1]; // Largest size
        if (eventData.video) output.video = eventData.video;
        if (eventData.audio) output.audio = eventData.audio;
        if (eventData.voice) output.voice = eventData.voice;
        if (eventData.document) output.document = eventData.document;
        if (eventData.sticker) output.sticker = eventData.sticker;
        if (eventData.animation) output.animation = eventData.animation;
        if (eventData.location) output.location = eventData.location;
        if (eventData.contact) output.contact = eventData.contact;
        if (eventData.poll) output.poll = eventData.poll;
        if (eventData.venue) output.venue = eventData.venue;
        if (eventData.reply_to_message) {
          output.replyToMessage = {
            messageId: eventData.reply_to_message.message_id,
            text: eventData.reply_to_message.text,
            from: eventData.reply_to_message.from,
          };
        }

        if (options.includeChatInfo && eventData.chat) {
          output.chat = eventData.chat;
        } else if (eventData.chat) {
          output.chatId = eventData.chat.id;
          output.chatType = eventData.chat.type;
        }

        if (options.includeUserInfo && eventData.from) {
          output.from = eventData.from;
        } else if (eventData.from) {
          output.userId = eventData.from.id;
          output.username = eventData.from.username;
          output.firstName = eventData.from.first_name;
        }
        break;

      case "callback_query":
        output.callbackQueryId = eventData.id;
        output.callbackData = eventData.data;
        output.chatInstance = eventData.chat_instance;

        if (eventData.message) {
          output.messageId = eventData.message.message_id;
          output.messageText = eventData.message.text;
          if (options.includeChatInfo) {
            output.chat = eventData.message.chat;
          } else {
            output.chatId = eventData.message.chat.id;
          }
        }

        if (options.includeUserInfo && eventData.from) {
          output.from = eventData.from;
        } else if (eventData.from) {
          output.userId = eventData.from.id;
          output.username = eventData.from.username;
          output.firstName = eventData.from.first_name;
        }
        break;

      case "inline_query":
        output.inlineQueryId = eventData.id;
        output.query = eventData.query;
        output.offset = eventData.offset;

        if (options.includeUserInfo && eventData.from) {
          output.from = eventData.from;
        } else if (eventData.from) {
          output.userId = eventData.from.id;
          output.username = eventData.from.username;
        }
        break;

      case "poll_answer":
        output.pollId = eventData.poll_id;
        output.optionIds = eventData.option_ids;

        if (options.includeUserInfo && eventData.user) {
          output.user = eventData.user;
        } else if (eventData.user) {
          output.userId = eventData.user.id;
        }
        break;

      case "chat_member":
      case "my_chat_member":
        output.date = eventData.date;
        output.oldStatus = eventData.old_chat_member?.status;
        output.newStatus = eventData.new_chat_member?.status;

        if (options.includeChatInfo && eventData.chat) {
          output.chat = eventData.chat;
        } else if (eventData.chat) {
          output.chatId = eventData.chat.id;
        }

        if (eventData.new_chat_member?.user) {
          output.member = eventData.new_chat_member.user;
        }

        if (options.includeUserInfo && eventData.from) {
          output.from = eventData.from;
        }
        break;

      default:
        output.raw = eventData;
    }

    return output;
  },

  async answerCallbackQuery(callbackQueryId) {
    try {
      const credentials = await this.getCredentials("telegram");
      if (!credentials?.botToken) return;

      const axios = require("axios");
      await axios.post(
        `https://api.telegram.org/bot${credentials.botToken}/answerCallbackQuery`,
        { callback_query_id: callbackQueryId },
        { timeout: 5000 }
      );
    } catch (error) {
      this.logger.warn("Failed to answer callback query", { error: error.message });
    }
  },
};

module.exports = TelegramTriggerNode;
