const { parameter, retry } = require("@nodedrop/node-sdk");
/**
 * Slack Message Node
 *
 * Send messages, files, and rich Block Kit content to Slack channels.
 * Supports message updates, deletions, reactions, and template expressions.
 *
 * Features:
 * - Send text messages and Block Kit layouts
 * - Upload files and attachments
 * - Update and delete messages
 * - Add reactions to messages
 * - Thread support with reply_broadcast
 * - Template expressions ({{json.field}})
 * - Automatic retry logic for rate limits
 * - Rich error handling
 */

const axios = require("axios");

const SlackMessageNode = {
  category: "action",
  displayName: "Slack Message",
  name: "slack-message",
  group: ["communication", "slack"],
  version: 2,
  description: "Send messages, files, and Block Kit content to Slack channels",
  ai: {
    description: "Send messages, files, and Block Kit content to Slack channels.",
    useCases: [
      "Notify channel about new lead",
      "Send daily report file",
      "Reply to thread on error"
    ],
    tags: ["slack", "message", "chat", "notification"],
    rules: [
      "Use Block Kit for rich layouts",
      "Provide Channel ID for updates/deletions"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#4A154B",
  defaults: {
    name: "Slack Message",
    operation: "sendMessage",
  },
  inputs: ["main"],
  outputs: ["main"],

  // Support both API Token and OAuth2 credentials
  credentials: [
    {
      name: "slack",
      displayName: "Slack API",
      required: false,
    },
    {
      name: "slackOAuth2",
      displayName: "Slack OAuth2",
      required: false,
      properties: [
        {
          name: "services",
          value: "messaging",
        },
      ],
    },
  ],

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: false,
      default: "",
      description: "Select Slack credentials (API Token or OAuth2). The node will automatically use available credentials.",
      placeholder: "Select credentials...",
      allowedTypes: ["slack", "slackOAuth2"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      default: "sendMessage",
      description: "Operation to perform",
      options: [
        {
          name: "Send Message",
          value: "sendMessage",
          description: "Send a text or Block Kit message",
        },
        {
          name: "Update Message",
          value: "updateMessage",
          description: "Update an existing message",
        },
        {
          name: "Delete Message",
          value: "deleteMessage",
          description: "Delete a message",
        },
        {
          name: "Upload File",
          value: "uploadFile",
          description: "Upload a file to a channel",
        },
        {
          name: "Add Reaction",
          value: "addReaction",
          description: "Add an emoji reaction to a message",
        },
      ],
    },

    // Send Message fields
    {
      displayName: "Channel",
      name: "channel",
      type: "expression",
      required: true,
      default: "",
      placeholder: "#general or C1234567890 or {{json.channel}}",
      description: "Channel name (with #), Channel ID, or template expression",
      displayOptions: {
        show: {
          operation: ["sendMessage", "uploadFile"],
        },
      },
    },
    {
      displayName: "Message Type",
      name: "messageType",
      type: "options",
      default: "text",
      description: "Type of message to send",
      options: [
        {
          name: "Text",
          value: "text",
          description: "Simple text message",
        },
        {
          name: "Block Kit",
          value: "blocks",
          description: "Rich message with Block Kit JSON",
        },
      ],
      displayOptions: {
        show: {
          operation: ["sendMessage", "updateMessage"],
        },
      },
    },
    {
      displayName: "Message",
      name: "message",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Hello from Node-Drop! or {{json.message}}",
      description: "Message text to send. Supports template expressions like {{json.field}}",
      displayOptions: {
        show: {
          operation: ["sendMessage", "updateMessage"],
          messageType: ["text"],
        },
      },
    },
    {
      displayName: "Blocks JSON",
      name: "blocks",
      type: "json",
      required: true,
      default: "[]",
      placeholder: '[{"type": "section", "text": {"type": "mrkdwn", "text": "Hello *World*"}}]',
      description: "Block Kit JSON array. See https://api.slack.com/block-kit",
      displayOptions: {
        show: {
          operation: ["sendMessage", "updateMessage"],
          messageType: ["blocks"],
        },
      },
    },
    {
      displayName: "Thread Timestamp",
      name: "threadTs",
      type: "expression",
      default: "",
      placeholder: "1234567890.123456 or {{json.threadTs}}",
      description: "Reply to a thread by providing the parent message timestamp",
      displayOptions: {
        show: {
          operation: ["sendMessage"],
        },
      },
    },

    // Update/Delete Message fields
    {
      displayName: "Channel",
      name: "channelId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "C1234567890 or {{json.channel}}",
      description: "Channel ID where the message exists",
      displayOptions: {
        show: {
          operation: ["updateMessage", "deleteMessage", "addReaction"],
        },
      },
    },
    {
      displayName: "Message Timestamp",
      name: "messageTs",
      type: "expression",
      required: true,
      default: "",
      placeholder: "1234567890.123456 or {{json.ts}}",
      description: "Timestamp of the message to update/delete/react to",
      displayOptions: {
        show: {
          operation: ["updateMessage", "deleteMessage", "addReaction"],
        },
      },
    },

    // Upload File fields
    {
      displayName: "File Content",
      name: "fileContent",
      type: "expression",
      required: true,
      default: "",
      placeholder: "File content or {{json.fileData}}",
      description: "File content to upload (text or base64 encoded binary)",
      displayOptions: {
        show: {
          operation: ["uploadFile"],
        },
      },
    },
    {
      displayName: "Filename",
      name: "filename",
      type: "expression",
      required: true,
      default: "",
      placeholder: "document.txt or {{json.filename}}",
      description: "Name of the file",
      displayOptions: {
        show: {
          operation: ["uploadFile"],
        },
      },
    },
    {
      displayName: "Initial Comment",
      name: "initialComment",
      type: "expression",
      default: "",
      placeholder: "Here's the file or {{json.comment}}",
      description: "Optional message to include with the file",
      displayOptions: {
        show: {
          operation: ["uploadFile"],
        },
      },
    },

    // Add Reaction fields
    {
      displayName: "Emoji Name",
      name: "emojiName",
      type: "expression",
      required: true,
      default: "",
      placeholder: "thumbsup or {{json.emoji}}",
      description: "Emoji name without colons (e.g., thumbsup, heart, rocket)",
      displayOptions: {
        show: {
          operation: ["addReaction"],
        },
      },
    },

    // Additional Options
    {
      displayName: "Additional Options",
      name: "additionalOptions",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional message options",
      displayOptions: {
        show: {
          operation: ["sendMessage"],
        },
      },
      options: [
        {
          displayName: "Username",
          name: "username",
          type: "string",
          default: "",
          description: "Bot username to display (requires chat:write.customize scope)",
        },
        {
          displayName: "Icon Emoji",
          name: "iconEmoji",
          type: "string",
          default: "",
          placeholder: ":robot_face:",
          description: "Emoji to use as the bot icon (requires chat:write.customize scope)",
        },
        {
          displayName: "Icon URL",
          name: "iconUrl",
          type: "string",
          default: "",
          placeholder: "https://example.com/icon.png",
          description: "Image URL to use as the bot icon (requires chat:write.customize scope)",
        },
        {
          displayName: "Link Names",
          name: "linkNames",
          type: "boolean",
          default: true,
          description: "Find and link channel names and usernames",
        },
        {
          displayName: "Parse Mode",
          name: "parse",
          type: "options",
          default: "none",
          description: "How to parse the message text",
          options: [
            {
              name: "None",
              value: "none",
            },
            {
              name: "Full",
              value: "full",
            },
          ],
        },
        {
          displayName: "Unfurl Links",
          name: "unfurlLinks",
          type: "boolean",
          default: true,
          description: "Enable unfurling of primarily text-based content",
        },
        {
          displayName: "Unfurl Media",
          name: "unfurlMedia",
          type: "boolean",
          default: true,
          description: "Enable unfurling of media content",
        },
        {
          displayName: "Reply Broadcast",
          name: "replyBroadcast",
          type: "boolean",
          default: false,
          description: "Send reply to channel (when replying in thread)",
        },
        {
          displayName: "Markdown",
          name: "mrkdwn",
          type: "boolean",
          default: true,
          description: "Enable Slack markdown formatting",
        },
        {
          displayName: "Metadata",
          name: "metadata",
          type: "json",
          default: "{}",
          placeholder: '{"event_type": "task_created", "event_payload": {"id": "123"}}',
          description: "Message metadata (JSON object)",
        },
      ],
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional configuration options",
      options: [
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
        {
          displayName: "Max Retries",
          name: "maxRetries",
          type: "number",
          default: 3,
          description: "Number of retry attempts for rate limits",
        },
        {
          displayName: "Retry Delay (ms)",
          name: "retryDelay",
          type: "number",
          default: 1000,
          description: "Initial delay between retries (exponential backoff)",
        },
      ],
    },
  ],

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const operation = this.getNodeParameter("operation");
    const options = parameter(this, "options", {});

    try {
      // Get credentials - try both authentication methods
      let credentials = null;
      let accessToken = null;

      // Try API Token first
      try {
        credentials = await this.getCredentials("slack");
        if (credentials && credentials.accessToken) {
          accessToken = credentials.accessToken;
        }
      } catch (error) {
        // API Token not configured, try OAuth2
      }

      // If no API Token, try OAuth2
      if (!accessToken) {
        try {
          credentials = await this.getCredentials("slackOAuth2");
          if (credentials && credentials.accessToken) {
            accessToken = credentials.accessToken;
          }
        } catch (error) {
          // OAuth2 not configured either
        }
      }

      if (!accessToken) {
        throw new Error("Slack credentials are required. Please configure either Slack API Token or Slack OAuth2 credentials.");
      }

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
            case "sendMessage":
              result = await this.sendMessage(item, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "updateMessage":
              result = await this.updateMessage(item, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "deleteMessage":
              result = await this.deleteMessage(item, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "uploadFile":
              result = await this.uploadFile(item, accessToken, timeout, maxRetries, retryDelay);
              break;
            case "addReaction":
              result = await this.addReaction(item, accessToken, timeout, maxRetries, retryDelay);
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
      this.logger.error("Slack Message Node Error:", {
        operation,
        error: error.message,
      });
      throw error;
    }
  },

  /**
   * Send a message to a Slack channel
   */
  async sendMessage(item, accessToken, timeout, maxRetries, retryDelay) {
    const channel = this.resolveValue(this.getNodeParameter("channel"), item.json);
    const messageType = parameter(this, "messageType", "text");
    const threadTs = this.resolveValue(parameter(this, "threadTs", ""), item.json);
    const additionalOptions = parameter(this, "additionalOptions", {});

    // Validate channel
    if (!channel || channel.trim() === "") {
      throw new Error("Channel is required");
    }

    // Build payload
    const payload = {
      channel: channel.trim(),
      link_names: additionalOptions.linkNames !== false,
      unfurl_links: additionalOptions.unfurlLinks !== false,
      unfurl_media: additionalOptions.unfurlMedia !== false,
      mrkdwn: additionalOptions.mrkdwn !== false,
    };

    // Add message content
    if (messageType === "blocks") {
      const blocksParam = this.getNodeParameter("blocks");
      const blocks = typeof blocksParam === "string" ? JSON.parse(blocksParam) : blocksParam;
      payload.blocks = blocks;
      // Fallback text for notifications
      payload.text = "New message";
    } else {
      const message = this.resolveValue(this.getNodeParameter("message"), item.json);
      if (!message || message.trim() === "") {
        throw new Error("Message is required");
      }
      payload.text = message;
    }

    // Add optional parameters
    if (threadTs) {
      payload.thread_ts = threadTs;
      if (additionalOptions.replyBroadcast) {
        payload.reply_broadcast = true;
      }
    }
    if (additionalOptions.username) {
      payload.username = additionalOptions.username;
    }
    if (additionalOptions.iconEmoji) {
      payload.icon_emoji = additionalOptions.iconEmoji;
    }
    if (additionalOptions.iconUrl) {
      payload.icon_url = additionalOptions.iconUrl;
    }
    if (additionalOptions.parse && additionalOptions.parse !== "none") {
      payload.parse = additionalOptions.parse;
    }
    if (additionalOptions.metadata) {
      const metadata = typeof additionalOptions.metadata === "string"
        ? JSON.parse(additionalOptions.metadata)
        : additionalOptions.metadata;
      payload.metadata = metadata;
    }

    this.logger.info("Sending Slack message", {
      channel: payload.channel,
      messageType,
      hasThread: !!threadTs,
    });

    // Send message with retry logic
    const response = await this.makeSlackRequest(
      "https://slack.com/api/chat.postMessage",
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      channel: response.channel,
      timestamp: response.ts,
      messageLink: `https://slack.com/archives/${response.channel}/p${response.ts.replace(".", "")}`,
      message: response.message,
    };
  },

  /**
   * Update an existing message
   */
  async updateMessage(item, accessToken, timeout, maxRetries, retryDelay) {
    const channelId = this.resolveValue(this.getNodeParameter("channelId"), item.json);
    const messageTs = this.resolveValue(this.getNodeParameter("messageTs"), item.json);
    const messageType = parameter(this, "messageType", "text");

    if (!channelId || !messageTs) {
      throw new Error("Channel ID and Message Timestamp are required");
    }

    const payload = {
      channel: channelId,
      ts: messageTs,
    };

    // Add message content
    if (messageType === "blocks") {
      const blocksParam = this.getNodeParameter("blocks");
      const blocks = typeof blocksParam === "string" ? JSON.parse(blocksParam) : blocksParam;
      payload.blocks = blocks;
      payload.text = "Updated message";
    } else {
      const message = this.resolveValue(this.getNodeParameter("message"), item.json);
      if (!message || message.trim() === "") {
        throw new Error("Message is required");
      }
      payload.text = message;
    }

    this.logger.info("Updating Slack message", {
      channel: channelId,
      timestamp: messageTs,
    });

    const response = await this.makeSlackRequest(
      "https://slack.com/api/chat.update",
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      channel: response.channel,
      timestamp: response.ts,
      message: response.message,
    };
  },

  /**
   * Delete a message
   */
  async deleteMessage(item, accessToken, timeout, maxRetries, retryDelay) {
    const channelId = this.resolveValue(this.getNodeParameter("channelId"), item.json);
    const messageTs = this.resolveValue(this.getNodeParameter("messageTs"), item.json);

    if (!channelId || !messageTs) {
      throw new Error("Channel ID and Message Timestamp are required");
    }

    const payload = {
      channel: channelId,
      ts: messageTs,
    };

    this.logger.info("Deleting Slack message", {
      channel: channelId,
      timestamp: messageTs,
    });

    const response = await this.makeSlackRequest(
      "https://slack.com/api/chat.delete",
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      channel: response.channel,
      timestamp: response.ts,
    };
  },

  /**
   * Upload a file to Slack
   */
  async uploadFile(item, accessToken, timeout, maxRetries, retryDelay) {
    const channel = this.resolveValue(this.getNodeParameter("channel"), item.json);
    const fileContent = this.resolveValue(this.getNodeParameter("fileContent"), item.json);
    const filename = this.resolveValue(this.getNodeParameter("filename"), item.json);
    const initialComment = this.resolveValue(parameter(this, "initialComment", ""), item.json);

    if (!channel || !fileContent || !filename) {
      throw new Error("Channel, file content, and filename are required");
    }

    const payload = {
      channels: channel,
      content: fileContent,
      filename: filename,
    };

    if (initialComment) {
      payload.initial_comment = initialComment;
    }

    this.logger.info("Uploading file to Slack", {
      channel,
      filename,
    });

    const response = await this.makeSlackRequest(
      "https://slack.com/api/files.upload",
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      file: {
        id: response.file.id,
        name: response.file.name,
        url: response.file.url_private,
        permalink: response.file.permalink,
      },
    };
  },

  /**
   * Add a reaction to a message
   */
  async addReaction(item, accessToken, timeout, maxRetries, retryDelay) {
    const channelId = this.resolveValue(this.getNodeParameter("channelId"), item.json);
    const messageTs = this.resolveValue(this.getNodeParameter("messageTs"), item.json);
    const emojiName = this.resolveValue(this.getNodeParameter("emojiName"), item.json);

    if (!channelId || !messageTs || !emojiName) {
      throw new Error("Channel ID, Message Timestamp, and Emoji Name are required");
    }

    // Remove colons if present
    const cleanEmoji = emojiName.replace(/:/g, "");

    const payload = {
      channel: channelId,
      timestamp: messageTs,
      name: cleanEmoji,
    };

    this.logger.info("Adding reaction to Slack message", {
      channel: channelId,
      timestamp: messageTs,
      emoji: cleanEmoji,
    });

    await this.makeSlackRequest(
      "https://slack.com/api/reactions.add",
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      channel: channelId,
      timestamp: messageTs,
      reaction: cleanEmoji,
    };
  },

  /**
   * Make a Slack API request with retry logic
   */
  async makeSlackRequest(url, payload, accessToken, timeout, maxRetries, retryDelay) {
    return retry(async () => {
      const response = await axios.post(url, payload, {
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" }, timeout,
      });
      if (!response.data.ok) {
        const error = this.handleSlackError(response.data.error);
        if (["rate_limited", "ratelimited"].includes(response.data.error)) error.status = 429;
        throw error;
      }
      return response.data;
    }, { method: "POST", maxRetries, retryDelay });
  },

  /**
   * Handle Slack API errors with helpful messages
   */
  handleSlackError(errorCode) {
    const errorMessages = {
      channel_not_found: "Channel not found. Check the channel ID or name.",
      not_in_channel: "Bot is not in the channel. Invite the bot to the channel first.",
      is_archived: "Channel is archived. Unarchive the channel to send messages.",
      msg_too_long: "Message is too long. Slack messages must be under 40,000 characters.",
      no_text: "Message text is required.",
      rate_limited: "Rate limit exceeded. Please slow down your requests.",
      invalid_auth: "Invalid authentication token. Check your credentials.",
      token_revoked: "Token has been revoked. Please re-authenticate.",
      account_inactive: "Account is inactive.",
      missing_scope: "Missing required OAuth scope. Check your app permissions.",
      message_not_found: "Message not found. Check the timestamp and channel.",
      cant_delete_message: "Cannot delete message. You can only delete messages sent by your bot.",
      cant_update_message: "Cannot update message. You can only update messages sent by your bot.",
      already_reacted: "You have already reacted with this emoji.",
      invalid_name: "Invalid emoji name.",
      too_many_emoji: "Too many emoji in message.",
      no_reaction: "Reaction does not exist.",
    };

    const message = errorMessages[errorCode] || `Slack API error: ${errorCode}`;
    const error = new Error(message);
    error.slackError = errorCode;
    return error;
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

  /**
   * Sleep utility for retry delays
   */
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },
};

module.exports = SlackMessageNode;
