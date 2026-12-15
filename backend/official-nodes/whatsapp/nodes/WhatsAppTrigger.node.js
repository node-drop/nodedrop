const { parameter } = require("@nodedrop/node-sdk");
/**
 * WhatsApp Trigger Node
 *
 * Triggers workflows when WhatsApp events occur via webhook.
 * Supports incoming messages, message status updates, and more.
 *
 * Features:
 * - Incoming text messages
 * - Incoming media messages (image, audio, video, document)
 * - Interactive message responses (button clicks, list selections)
 * - Message status updates (sent, delivered, read)
 * - Location and contact messages
 * - Phone number filtering
 * - Keyword/pattern matching
 *
 * Note: Requires WhatsApp webhook configuration in Meta Developer Portal
 */

const crypto = require("crypto");

const WhatsAppTriggerNode = {
  category: "trigger",
  executionCapability: "trigger",
  displayName: "WhatsApp Trigger",
  name: "whatsapp-trigger",
  group: ["trigger", "whatsapp"],
  triggerType: "webhook",
  version: 1,
  description: "Trigger workflows from WhatsApp events (messages, status updates, etc.)",
  ai: {
    description: "Trigger workflows from WhatsApp events including incoming messages, button clicks, and status updates.",
    useCases: [
      "Respond to customer inquiries",
      "Process order confirmations via button clicks",
      "Track message delivery status"
    ],
    tags: ["whatsapp", "trigger", "webhook", "realtime", "meta"],
    rules: [
      "Configure webhook URL in Meta Developer Portal",
      "Set verify token for webhook validation"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "WhatsApp Trigger",
    eventType: "message",
  },
  inputs: [],
  outputs: ["main"],

  credentials: [
    {
      name: "whatsapp",
      displayName: "WhatsApp Business API",
      required: false,
    },
  ],

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: false,
      default: "",
      description: "Select WhatsApp Business API credentials (optional, used for auto mark-as-read)",
      placeholder: "Select credentials...",
      allowedTypes: ["whatsapp"],
    },
    {
      displayName: "Webhook URL",
      name: "webhookUrl",
      type: "custom",
      required: false,
      default: "",
      description: "Copy this URL and add it to your Meta App's WhatsApp webhook configuration",
      component: "UrlGenerator",
      componentProps: {
        mode: "test",
      },
    },
    {
      displayName: "Verify Token",
      name: "verifyToken",
      type: "string",
      required: true,
      default: "",
      placeholder: "my_secure_verify_token",
      description: "Token used to verify webhook subscription (must match Meta App configuration)",
    },
    {
      displayName: "Event Type",
      name: "eventType",
      type: "options",
      required: true,
      default: "message",
      description: "Type of WhatsApp event to listen for",
      options: [
        {
          name: "Incoming Message",
          value: "message",
          description: "When a message is received",
        },
        {
          name: "Message Status",
          value: "status",
          description: "When message status changes (sent, delivered, read)",
        },
        {
          name: "All Events",
          value: "all",
          description: "Trigger on any WhatsApp event",
        },
      ],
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
        { name: "Image", value: "image" },
        { name: "Audio", value: "audio" },
        { name: "Video", value: "video" },
        { name: "Document", value: "document" },
        { name: "Sticker", value: "sticker" },
        { name: "Location", value: "location" },
        { name: "Contacts", value: "contacts" },
        { name: "Button Response", value: "button" },
        { name: "List Response", value: "interactive" },
      ],
      displayOptions: {
        show: {
          eventType: ["message", "all"],
        },
      },
    },

    // Status filter
    {
      displayName: "Status Filter",
      name: "statusFilter",
      type: "multiOptions",
      default: [],
      description: "Only trigger for specific status updates (leave empty for all)",
      options: [
        { name: "Sent", value: "sent" },
        { name: "Delivered", value: "delivered" },
        { name: "Read", value: "read" },
        { name: "Failed", value: "failed" },
      ],
      displayOptions: {
        show: {
          eventType: ["status", "all"],
        },
      },
    },

    // Phone number filter
    {
      displayName: "Phone Number Filter",
      name: "phoneFilter",
      type: "string",
      default: "",
      placeholder: "14155238886, 14155238887",
      description: "Only trigger for specific phone numbers (comma-separated, with country code)",
      displayOptions: {
        show: {
          eventType: ["message", "all"],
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
          displayName: "Verify Signature",
          name: "verifySignature",
          type: "boolean",
          default: true,
          description: "Verify Meta webhook signature for security",
        },
        {
          displayName: "App Secret",
          name: "appSecret",
          type: "password",
          default: "",
          description: "Meta App Secret for signature verification (required if Verify Signature is enabled)",
          displayOptions: {
            show: {
              verifySignature: [true],
            },
          },
        },
        {
          displayName: "Auto Mark as Read",
          name: "autoMarkRead",
          type: "boolean",
          default: false,
          description: "Automatically mark incoming messages as read",
        },
        {
          displayName: "Include Profile Info",
          name: "includeProfile",
          type: "boolean",
          default: false,
          description: "Fetch and include sender's WhatsApp profile info",
        },
      ],
    },
  ],

  async execute(inputData) {
    const webhookData = inputData.main?.[0]?.[0] || {};
    const actualData = webhookData.json || webhookData;
    const headers = webhookData.headers || inputData.headers || {};
    const query = webhookData.query || inputData.query || {};

    // Handle webhook verification (GET request)
    if (query["hub.mode"] === "subscribe" && query["hub.verify_token"]) {
      const verifyToken = parameter(this, "verifyToken", "");

      if (query["hub.verify_token"] === verifyToken) {
        this.logger.info("WhatsApp webhook verification successful");
        return [{
          main: [{
            json: {
              challenge: query["hub.challenge"],
              _isVerification: true,
            },
          }],
        }];
      } else {
        this.logger.warn("WhatsApp webhook verification failed - token mismatch");
        return [{ main: [] }];
      }
    }

    // Verify signature if enabled
    const options = parameter(this, "options", {});
    if (options.verifySignature && options.appSecret) {
      const signature = headers["x-hub-signature-256"];
      if (!this.verifyWebhookSignature(actualData, signature, options.appSecret)) {
        this.logger.warn("WhatsApp webhook signature verification failed");
        return [{ main: [] }];
      }
    }

    // Process webhook payload
    if (!actualData.entry || !Array.isArray(actualData.entry)) {
      this.logger.debug("No entry data in webhook payload");
      return [{ main: [] }];
    }

    const results = [];
    const eventType = this.getNodeParameter("eventType");

    for (const entry of actualData.entry) {
      const changes = entry.changes || [];

      for (const change of changes) {
        if (change.field !== "messages") continue;

        const value = change.value || {};
        const metadata = value.metadata || {};
        const contacts = value.contacts || [];
        const messages = value.messages || [];
        const statuses = value.statuses || [];

        // Process incoming messages
        if ((eventType === "message" || eventType === "all") && messages.length > 0) {
          for (const message of messages) {
            if (await this.shouldTriggerMessage(message)) {
              const contact = contacts.find(c => c.wa_id === message.from) || {};

              const output = {
                eventType: "message",
                messageId: message.id,
                timestamp: message.timestamp,
                from: message.from,
                senderName: contact.profile?.name || null,
                phoneNumberId: metadata.phone_number_id,
                displayPhoneNumber: metadata.display_phone_number,
                messageType: message.type,
                ...this.extractMessageContent(message),
              };

              // Auto mark as read if enabled
              if (options.autoMarkRead) {
                await this.markAsRead(message.id, metadata.phone_number_id);
              }

              results.push({ json: output });
            }
          }
        }

        // Process status updates
        if ((eventType === "status" || eventType === "all") && statuses.length > 0) {
          for (const status of statuses) {
            if (await this.shouldTriggerStatus(status)) {
              const output = {
                eventType: "status",
                messageId: status.id,
                status: status.status,
                timestamp: status.timestamp,
                recipientId: status.recipient_id,
                phoneNumberId: metadata.phone_number_id,
                conversation: status.conversation || null,
                pricing: status.pricing || null,
              };

              if (status.errors) {
                output.errors = status.errors;
              }

              results.push({ json: output });
            }
          }
        }
      }
    }

    if (results.length === 0) {
      this.logger.debug("No events matched trigger conditions");
      return [{ main: [] }];
    }

    this.logger.info(`WhatsApp trigger processed ${results.length} event(s)`);
    return [{ main: results }];
  },

  /**
   * Check if message should trigger based on filters
   */
  async shouldTriggerMessage(message) {
    // Message type filter
    const messageTypeFilter = parameter(this, "messageTypeFilter", []);
    if (messageTypeFilter.length > 0) {
      const messageType = message.type === "interactive" ? "interactive" : message.type;
      if (!messageTypeFilter.includes(messageType)) {
        return false;
      }
    }

    // Phone number filter
    const phoneFilter = parameter(this, "phoneFilter", "");
    if (phoneFilter) {
      const allowedPhones = phoneFilter
        .split(",")
        .map(p => p.trim().replace(/[\s+\-()]/g, ""))
        .filter(p => p);

      if (allowedPhones.length > 0) {
        const senderPhone = message.from.replace(/[\s+\-()]/g, "");
        if (!allowedPhones.includes(senderPhone)) {
          return false;
        }
      }
    }

    // Get message text for keyword/pattern filtering
    const messageText = this.getMessageText(message);

    // Keyword filter
    const keywordFilter = parameter(this, "keywordFilter", "");
    if (keywordFilter && messageText) {
      const keywords = keywordFilter
        .split(",")
        .map(k => k.trim().toLowerCase())
        .filter(k => k);

      if (keywords.length > 0) {
        const text = messageText.toLowerCase();
        const hasKeyword = keywords.some(keyword => text.includes(keyword));
        if (!hasKeyword) {
          return false;
        }
      }
    }

    // Pattern filter (regex)
    const patternFilter = parameter(this, "patternFilter", "");
    if (patternFilter && messageText) {
      try {
        const regex = new RegExp(patternFilter, "i");
        if (!regex.test(messageText)) {
          return false;
        }
      } catch (error) {
        this.logger.warn("Invalid regex pattern", { pattern: patternFilter, error: error.message });
      }
    }

    return true;
  },

  /**
   * Check if status should trigger based on filters
   */
  async shouldTriggerStatus(status) {
    const statusFilter = parameter(this, "statusFilter", []);
    if (statusFilter.length > 0 && !statusFilter.includes(status.status)) {
      return false;
    }
    return true;
  },

  /**
   * Extract message content based on type
   */
  extractMessageContent(message) {
    const content = {};

    switch (message.type) {
      case "text":
        content.text = message.text?.body || "";
        break;

      case "image":
        content.image = {
          id: message.image?.id,
          mimeType: message.image?.mime_type,
          sha256: message.image?.sha256,
          caption: message.image?.caption || null,
        };
        break;

      case "audio":
        content.audio = {
          id: message.audio?.id,
          mimeType: message.audio?.mime_type,
          voice: message.audio?.voice || false,
        };
        break;

      case "video":
        content.video = {
          id: message.video?.id,
          mimeType: message.video?.mime_type,
          sha256: message.video?.sha256,
          caption: message.video?.caption || null,
        };
        break;

      case "document":
        content.document = {
          id: message.document?.id,
          mimeType: message.document?.mime_type,
          sha256: message.document?.sha256,
          filename: message.document?.filename || null,
          caption: message.document?.caption || null,
        };
        break;

      case "sticker":
        content.sticker = {
          id: message.sticker?.id,
          mimeType: message.sticker?.mime_type,
          animated: message.sticker?.animated || false,
        };
        break;

      case "location":
        content.location = {
          latitude: message.location?.latitude,
          longitude: message.location?.longitude,
          name: message.location?.name || null,
          address: message.location?.address || null,
        };
        break;

      case "contacts":
        content.contacts = message.contacts || [];
        break;

      case "button":
        content.button = {
          text: message.button?.text,
          payload: message.button?.payload,
        };
        break;

      case "interactive":
        if (message.interactive?.type === "button_reply") {
          content.buttonReply = {
            id: message.interactive.button_reply?.id,
            title: message.interactive.button_reply?.title,
          };
        } else if (message.interactive?.type === "list_reply") {
          content.listReply = {
            id: message.interactive.list_reply?.id,
            title: message.interactive.list_reply?.title,
            description: message.interactive.list_reply?.description,
          };
        }
        break;

      case "reaction":
        content.reaction = {
          messageId: message.reaction?.message_id,
          emoji: message.reaction?.emoji,
        };
        break;

      default:
        content.raw = message;
    }

    // Include context if replying to a message
    if (message.context) {
      content.context = {
        messageId: message.context.id,
        from: message.context.from,
      };
    }

    return content;
  },

  /**
   * Get text content from message for filtering
   */
  getMessageText(message) {
    switch (message.type) {
      case "text":
        return message.text?.body || "";
      case "image":
        return message.image?.caption || "";
      case "video":
        return message.video?.caption || "";
      case "document":
        return message.document?.caption || "";
      case "button":
        return message.button?.text || "";
      case "interactive":
        if (message.interactive?.button_reply) {
          return message.interactive.button_reply.title || "";
        }
        if (message.interactive?.list_reply) {
          return message.interactive.list_reply.title || "";
        }
        return "";
      default:
        return "";
    }
  },

  /**
   * Verify webhook signature
   */
  verifyWebhookSignature(payload, signature, appSecret) {
    if (!signature || !appSecret) return false;

    try {
      const payloadString = typeof payload === "string" ? payload : JSON.stringify(payload);
      const expectedSignature = "sha256=" + crypto
        .createHmac("sha256", appSecret)
        .update(payloadString)
        .digest("hex");

      return crypto.timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(expectedSignature)
      );
    } catch (error) {
      this.logger.warn("Signature verification error", { error: error.message });
      return false;
    }
  },

  /**
   * Mark message as read
   */
  async markAsRead(messageId, phoneNumberId) {
    try {
      const credentials = await this.getCredentials("whatsapp");
      if (!credentials?.accessToken) return;

      const axios = require("axios");
      const apiVersion = credentials.apiVersion || "v18.0";

      await axios.post(
        `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
        {
          messaging_product: "whatsapp",
          status: "read",
          message_id: messageId,
        },
        {
          headers: {
            Authorization: `Bearer ${credentials.accessToken}`,
            "Content-Type": "application/json",
          },
        }
      );
    } catch (error) {
      this.logger.warn("Failed to mark message as read", { messageId, error: error.message });
    }
  },
};

module.exports = WhatsAppTriggerNode;
