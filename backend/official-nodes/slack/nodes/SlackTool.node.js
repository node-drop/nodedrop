/**
 * Slack Tool Node
 *
 * Enables AI Agent to send messages and interact with Slack.
 * Connect this node to the AI Agent's 'tools' input to enable Slack capabilities.
 *
 * Features:
 * - Send messages to channels
 * - Reply to threads
 * - List channels
 * - Get user information
 */

const { WebClient } = require('@slack/web-api');

const SlackToolNode = {
  category: 'tool', // Indicates this is a tool node
  displayName: 'Slack Tool',
  name: 'slack-tool',
  group: ['ai', 'tool'],
  version: 1,
  description: 'Send Slack messages and interact with Slack (service node for AI Agent)',
  ai: {
    description: "Enables AI Agent to send Slack messages. This is a TOOL node - connect to ai-agent's toolService input, NOT to main flow.",
    useCases: [
      "AI Agent sends notifications to Slack",
      "Agent reports task completion to channel",
      "Chatbot posts updates to team"
    ],
    tags: ["slack", "ai", "tool", "agent", "messaging", "notification"],
    rules: [
      "Connect ONLY to ai-agent's toolService input",
      "Output is 'toolService', NOT 'main'",
      "Do NOT place in main workflow flow",
      "Position BELOW the ai-agent node"
    ],
    recommendations: {
      connectsBefore: ["ai-agent"],
      neverConnectTo: ["manual-trigger", "webhook", "http-response", "delay", "code"]
    },
    complexityScore: 1
  },
  icon: 'file:icon.svg',
  color: '#4A154B',
  defaults: {
    name: 'Slack Tool',
  },
  inputs: [],
  outputs: ['tool'], // Output to connect to AI Agent's tools input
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
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Slack credentials (API Token or OAuth2)",
      placeholder: "Select Slack credentials...",
      allowedTypes: ["slack", "slackOAuth2"],
    },
  ],

  /**
   * Get the tool definition for the AI model
   * Implements ToolNodeInterface.getDefinition()
   *
   * @returns {Object} Tool definition with name, description, and parameters
   */
  getDefinition() {
    return {
      name: 'slack_send_message',
      description: 'Send a message to a Slack channel. Use this to communicate with team members, post updates, or send notifications to Slack channels.',
      parameters: {
        type: 'object',
        properties: {
          channel: {
            type: 'string',
            description: 'Channel name (with #) or channel ID (e.g., "#general" or "C1234567890")',
          },
          text: {
            type: 'string',
            description: 'The message text to send',
          },
          thread_ts: {
            type: 'string',
            description: 'Optional: Thread timestamp to reply to an existing thread',
          },
        },
        required: ['channel', 'text'],
      },
    };
  },

  /**
   * Execute the Slack tool
   * Implements ToolNodeInterface.executeTool()
   *
   * @param {Object} args - Tool arguments
   * @param {string} args.channel - Channel name or ID
   * @param {string} args.text - Message text
   * @param {string} [args.thread_ts] - Optional thread timestamp
   * @returns {Promise<Object>} Tool result with success status and data/error
   */
  async executeTool(args) {
    try {
      // Validate required parameters
      if (!args.channel || typeof args.channel !== 'string') {
        return {
          success: false,
          error: 'Channel parameter is required and must be a string',
        };
      }

      if (!args.text || typeof args.text !== 'string') {
        return {
          success: false,
          error: 'Text parameter is required and must be a string',
        };
      }

      // Get Slack credentials - try both authentication methods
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
        return {
          success: false,
          error: 'Slack credentials not configured. Please configure either Slack API Token or Slack OAuth2 credentials.',
        };
      }

      // Create Slack client
      const client = new WebClient(accessToken);

      this.logger?.info('[Slack Tool] Sending message', {
        channel: args.channel,
        hasThreadTs: !!args.thread_ts,
      });

      // Prepare message options
      const options = {
        channel: args.channel,
        text: args.text,
      };

      // Add thread_ts if provided
      if (args.thread_ts) {
        options.thread_ts = args.thread_ts;
      }

      // Send the message
      const result = await client.chat.postMessage(options);

      this.logger?.info('[Slack Tool] Message sent successfully', {
        channel: args.channel,
        ts: result.ts,
      });

      return {
        success: true,
        data: {
          message: 'Message sent successfully',
          channel: result.channel,
          timestamp: result.ts,
          thread_ts: result.thread_ts,
        },
      };
    } catch (error) {
      this.logger?.error('[Slack Tool] Failed to send message', {
        channel: args.channel,
        error: error.message,
      });

      // Handle specific Slack API errors
      if (error.data?.error === 'channel_not_found') {
        return {
          success: false,
          error: `Channel '${args.channel}' not found. Make sure the channel exists and the bot is invited.`,
        };
      } else if (error.data?.error === 'not_in_channel') {
        return {
          success: false,
          error: `Bot is not a member of channel '${args.channel}'. Please invite the bot to the channel first.`,
        };
      } else if (error.data?.error === 'invalid_auth') {
        return {
          success: false,
          error: 'Invalid Slack authentication. Please check your credentials.',
        };
      } else {
        return {
          success: false,
          error: `Failed to send Slack message: ${error.message}`,
        };
      }
    }
  },

  /**
   * Execute method (required for node interface)
   * Service nodes don't execute directly - they're called by the AI Agent
   */
  execute: async function () {
    throw new Error(
      'Slack Tool is a service node and should not be executed directly. ' +
        'Connect it to an AI Agent node instead.'
    );
  },
};

module.exports = SlackToolNode;
