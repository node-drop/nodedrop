const { parameter } = require("@nodedrop/node-sdk");
/**
 * Slack Trigger Node
 *
 * Triggers workflows when Slack events occur.
 * Supports multiple event types including messages, reactions, mentions, and more.
 *
 * Features:
 * - Multiple event types (messages, reactions, mentions, etc.)
 * - Channel filtering
 * - User filtering
 * - Keyword/pattern matching
 * - Bot message filtering
 * - Thread detection
 * - Rich event data output
 *
 * Note: Requires Slack Events API configuration and webhook URL setup
 */

const SlackTriggerNode = {
  category: "trigger",
  executionCapability: "trigger",
  displayName: "Slack Trigger",
  name: "slack-trigger",
  group: ["trigger", "slack"],
  triggerType: "webhook",
  version: 1,
  description: "Trigger workflows from Slack events (messages, reactions, mentions, etc.)",
  ai: {
    description: "Trigger workflows from Slack events (messages, reactions, mentions, etc.)",
    useCases: [
      "Trigger on @mention",
      "Watch for specific emoji reaction"
    ],
    tags: ["slack", "trigger", "webhook", "realtime"],
    rules: [
      "Configure Request URL in Slack App settings",
      "Use filters to reduce noise"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#4A154B",
  defaults: {
    name: "Slack Trigger",
    eventType: "message",
  },
  inputs: [],
  outputs: ["main"],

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
    },
  ],

  properties: [
    {
      displayName: "Webhook URL",
      name: "webhookUrl",
      type: "custom",
      required: false,
      default: "",
      description: "Copy this URL and add it to your Slack App's Event Subscriptions",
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
      description: "Type of Slack event to listen for",
      options: [
        {
          name: "Message Posted",
          value: "message",
          description: "When a message is posted in a channel",
        },
        {
          name: "App Mention",
          value: "app_mention",
          description: "When your bot is @mentioned",
        },
        {
          name: "Reaction Added",
          value: "reaction_added",
          description: "When an emoji reaction is added to a message",
        },
        {
          name: "Reaction Removed",
          value: "reaction_removed",
          description: "When an emoji reaction is removed",
        },
        {
          name: "Channel Created",
          value: "channel_created",
          description: "When a new channel is created",
        },
        {
          name: "Channel Deleted",
          value: "channel_deleted",
          description: "When a channel is deleted",
        },
        {
          name: "Channel Renamed",
          value: "channel_rename",
          description: "When a channel is renamed",
        },
        {
          name: "Member Joined Channel",
          value: "member_joined_channel",
          description: "When a user joins a channel",
        },
        {
          name: "Member Left Channel",
          value: "member_left_channel",
          description: "When a user leaves a channel",
        },
        {
          name: "User Change",
          value: "user_change",
          description: "When a user's profile changes",
        },
        {
          name: "Team Join",
          value: "team_join",
          description: "When a new user joins the workspace",
        },
        {
          name: "File Shared",
          value: "file_shared",
          description: "When a file is shared in a channel",
        },
        {
          name: "Pin Added",
          value: "pin_added",
          description: "When an item is pinned in a channel",
        },
        {
          name: "Pin Removed",
          value: "pin_removed",
          description: "When an item is unpinned",
        },
      ],
    },

    // Message-specific filters
    {
      displayName: "Channel Filter",
      name: "channelFilter",
      type: "string",
      default: "",
      placeholder: "#general, #alerts or C1234567890, C9876543210",
      description: "Only trigger for specific channels (comma-separated). Leave empty for all channels.",
      displayOptions: {
        show: {
          eventType: ["message", "app_mention", "reaction_added", "reaction_removed", "file_shared"],
        },
      },
    },
    {
      displayName: "User Filter",
      name: "userFilter",
      type: "string",
      default: "",
      placeholder: "U1234567890, U9876543210",
      description: "Only trigger for specific users (comma-separated User IDs). Leave empty for all users.",
      displayOptions: {
        show: {
          eventType: ["message", "app_mention", "reaction_added", "reaction_removed"],
        },
      },
    },
    {
      displayName: "Ignore Bot Messages",
      name: "ignoreBots",
      type: "boolean",
      default: true,
      description: "Ignore messages from bots",
      displayOptions: {
        show: {
          eventType: ["message"],
        },
      },
    },
    {
      displayName: "Ignore Thread Replies",
      name: "ignoreThreads",
      type: "boolean",
      default: false,
      description: "Ignore messages that are replies in threads",
      displayOptions: {
        show: {
          eventType: ["message"],
        },
      },
    },
    {
      displayName: "Only Thread Replies",
      name: "onlyThreads",
      type: "boolean",
      default: false,
      description: "Only trigger for messages in threads",
      displayOptions: {
        show: {
          eventType: ["message"],
        },
      },
    },
    {
      displayName: "Keyword Filter",
      name: "keywordFilter",
      type: "string",
      default: "",
      placeholder: "urgent, help, error",
      description: "Only trigger if message contains these keywords (comma-separated, case-insensitive)",
      displayOptions: {
        show: {
          eventType: ["message", "app_mention"],
        },
      },
    },
    {
      displayName: "Pattern Filter (Regex)",
      name: "patternFilter",
      type: "string",
      default: "",
      placeholder: "^ERROR:|\\d{3}-\\d{3}-\\d{4}",
      description: "Only trigger if message matches this regex pattern",
      displayOptions: {
        show: {
          eventType: ["message", "app_mention"],
        },
      },
    },

    // Reaction-specific filters
    {
      displayName: "Emoji Filter",
      name: "emojiFilter",
      type: "string",
      default: "",
      placeholder: "thumbsup, heart, rocket",
      description: "Only trigger for specific emojis (comma-separated, without colons)",
      displayOptions: {
        show: {
          eventType: ["reaction_added", "reaction_removed"],
        },
      },
    },

    // Additional Options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional trigger options",
      options: [
        {
          displayName: "Include User Info",
          name: "includeUserInfo",
          type: "boolean",
          default: true,
          description: "Fetch and include full user profile information",
        },
        {
          displayName: "Include Channel Info",
          name: "includeChannelInfo",
          type: "boolean",
          default: true,
          description: "Fetch and include full channel information",
        },
        {
          displayName: "Include Message Context",
          name: "includeContext",
          type: "boolean",
          default: false,
          description: "Include surrounding messages for context (message events only)",
        },
        {
          displayName: "Context Messages Count",
          name: "contextCount",
          type: "number",
          default: 5,
          description: "Number of previous messages to include as context",
          displayOptions: {
            show: {
              includeContext: [true],
            },
          },
        },
        {
          displayName: "Verify Slack Signature",
          name: "verifySignature",
          type: "boolean",
          default: true,
          description: "Verify Slack request signature for security",
        },
        {
          displayName: "Save Event Logs",
          name: "saveEventLogs",
          type: "boolean",
          default: false,
          description: "Save all Slack events to database for debugging",
        },
      ],
    },
  ],

  async execute(inputData) {
    // Slack triggers are activated by incoming webhook requests
    // The webhook data is passed through inputData
    const webhookData = inputData.main?.[0]?.[0] || {};
    const actualData = webhookData.json || webhookData;

    // Handle Slack URL verification challenge
    if (actualData.type === "url_verification") {
      this.logger.info("Slack URL verification challenge received");
      return [
        {
          main: [
            {
              json: {
                challenge: actualData.challenge,
              },
            },
          ],
        },
      ];
    }

    // Handle Slack event
    if (actualData.type === "event_callback") {
      const event = actualData.event;
      const eventType = this.getNodeParameter("eventType");

      // Check if event type matches
      if (event.type !== eventType) {
        this.logger.debug(`Event type mismatch: expected ${eventType}, got ${event.type}`);
        return [{ main: [] }]; // Don't trigger
      }

      // Apply filters
      if (!(await this.shouldTrigger(event))) {
        this.logger.debug("Event filtered out by trigger conditions");
        return [{ main: [] }]; // Don't trigger
      }

      // Get options
      const options = parameter(this, "options", {});

      // Build output data
      const output = {
        eventType: event.type,
        eventId: actualData.event_id,
        eventTime: actualData.event_time,
        teamId: actualData.team_id,
        ...event,
      };

      // Enrich with additional data if requested
      if (options.includeUserInfo && event.user) {
        output.userInfo = await this.getUserInfo(event.user);
      }

      if (options.includeChannelInfo && event.channel) {
        output.channelInfo = await this.getChannelInfo(event.channel);
      }

      if (options.includeContext && event.type === "message" && event.channel && event.ts) {
        output.context = await this.getMessageContext(event.channel, event.ts, options.contextCount || 5);
      }

      this.logger.info("Slack event triggered workflow", {
        eventType: event.type,
        channel: event.channel,
        user: event.user,
      });

      return [
        {
          main: [
            {
              json: output,
            },
          ],
        },
      ];
    }

    // Unknown event type
    this.logger.warn("Unknown Slack event type", { type: actualData.type });
    return [{ main: [] }];
  },

  /**
   * Check if event should trigger based on filters
   */
  async shouldTrigger(event) {
    const eventType = this.getNodeParameter("eventType");

    // Message-specific filters
    if (eventType === "message" || eventType === "app_mention") {
      // Channel filter
      const channelFilter = parameter(this, "channelFilter", "");
      if (channelFilter) {
        const allowedChannels = channelFilter
          .split(",")
          .map((c) => c.trim().replace(/^#/, ""))
          .filter((c) => c);

        if (allowedChannels.length > 0) {
          const channelMatch = allowedChannels.some(
            (c) => c === event.channel || c === event.channel_name
          );
          if (!channelMatch) {
            return false;
          }
        }
      }

      // User filter
      const userFilter = parameter(this, "userFilter", "");
      if (userFilter) {
        const allowedUsers = userFilter
          .split(",")
          .map((u) => u.trim())
          .filter((u) => u);

        if (allowedUsers.length > 0 && !allowedUsers.includes(event.user)) {
          return false;
        }
      }

      // Bot filter
      if (eventType === "message") {
        const ignoreBots = parameter(this, "ignoreBots", true);
        if (ignoreBots && (event.bot_id || event.subtype === "bot_message")) {
          return false;
        }

        // Thread filters
        const ignoreThreads = parameter(this, "ignoreThreads", false);
        const onlyThreads = parameter(this, "onlyThreads", false);
        const isThread = !!event.thread_ts && event.thread_ts !== event.ts;

        if (ignoreThreads && isThread) {
          return false;
        }
        if (onlyThreads && !isThread) {
          return false;
        }
      }

      // Keyword filter
      const keywordFilter = parameter(this, "keywordFilter", "");
      if (keywordFilter && event.text) {
        const keywords = keywordFilter
          .split(",")
          .map((k) => k.trim().toLowerCase())
          .filter((k) => k);

        if (keywords.length > 0) {
          const text = event.text.toLowerCase();
          const hasKeyword = keywords.some((keyword) => text.includes(keyword));
          if (!hasKeyword) {
            return false;
          }
        }
      }

      // Pattern filter (regex)
      const patternFilter = parameter(this, "patternFilter", "");
      if (patternFilter && event.text) {
        try {
          const regex = new RegExp(patternFilter, "i");
          if (!regex.test(event.text)) {
            return false;
          }
        } catch (error) {
          this.logger.warn("Invalid regex pattern", { pattern: patternFilter, error: error.message });
        }
      }
    }

    // Reaction-specific filters
    if (eventType === "reaction_added" || eventType === "reaction_removed") {
      // Channel filter
      const channelFilter = parameter(this, "channelFilter", "");
      if (channelFilter) {
        const allowedChannels = channelFilter
          .split(",")
          .map((c) => c.trim().replace(/^#/, ""))
          .filter((c) => c);

        if (allowedChannels.length > 0) {
          const channelMatch = allowedChannels.some(
            (c) => c === event.item?.channel
          );
          if (!channelMatch) {
            return false;
          }
        }
      }

      // User filter
      const userFilter = parameter(this, "userFilter", "");
      if (userFilter) {
        const allowedUsers = userFilter
          .split(",")
          .map((u) => u.trim())
          .filter((u) => u);

        if (allowedUsers.length > 0 && !allowedUsers.includes(event.user)) {
          return false;
        }
      }

      // Emoji filter
      const emojiFilter = parameter(this, "emojiFilter", "");
      if (emojiFilter) {
        const allowedEmojis = emojiFilter
          .split(",")
          .map((e) => e.trim().replace(/:/g, ""))
          .filter((e) => e);

        if (allowedEmojis.length > 0 && !allowedEmojis.includes(event.reaction)) {
          return false;
        }
      }
    }

    return true;
  },

  /**
   * Get user information from Slack API
   */
  async getUserInfo(userId) {
    try {
      const credentials = await this.getCredentials("slack") || await this.getCredentials("slackOAuth2");
      if (!credentials || !credentials.accessToken) {
        return null;
      }

      const axios = require("axios");
      const response = await axios.get(`https://slack.com/api/users.info`, {
        params: { user: userId },
        headers: {
          Authorization: `Bearer ${credentials.accessToken}`,
        },
      });

      if (response.data.ok) {
        return response.data.user;
      }
    } catch (error) {
      this.logger.warn("Failed to fetch user info", { userId, error: error.message });
    }
    return null;
  },

  /**
   * Get channel information from Slack API
   */
  async getChannelInfo(channelId) {
    try {
      const credentials = await this.getCredentials("slack") || await this.getCredentials("slackOAuth2");
      if (!credentials || !credentials.accessToken) {
        return null;
      }

      const axios = require("axios");
      const response = await axios.get(`https://slack.com/api/conversations.info`, {
        params: { channel: channelId },
        headers: {
          Authorization: `Bearer ${credentials.accessToken}`,
        },
      });

      if (response.data.ok) {
        return response.data.channel;
      }
    } catch (error) {
      this.logger.warn("Failed to fetch channel info", { channelId, error: error.message });
    }
    return null;
  },

  /**
   * Get message context (surrounding messages)
   */
  async getMessageContext(channelId, timestamp, count = 5) {
    try {
      const credentials = await this.getCredentials("slack") || await this.getCredentials("slackOAuth2");
      if (!credentials || !credentials.accessToken) {
        return null;
      }

      const axios = require("axios");
      const response = await axios.get(`https://slack.com/api/conversations.history`, {
        params: {
          channel: channelId,
          latest: timestamp,
          limit: count,
          inclusive: false,
        },
        headers: {
          Authorization: `Bearer ${credentials.accessToken}`,
        },
      });

      if (response.data.ok) {
        return response.data.messages;
      }
    } catch (error) {
      this.logger.warn("Failed to fetch message context", { channelId, error: error.message });
    }
    return null;
  },
};

module.exports = SlackTriggerNode;
