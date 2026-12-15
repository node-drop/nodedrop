const { WebClient } = require("@slack/web-api");

const SlackNode = {
  identifier: "slack",
  displayName: "Slack",
  name: "slack",
  group: ["communication"],
  version: 1,
  description: "Send messages, upload files, and manage Slack channels",
  icon: "file:icon.svg",
  color: "#4A154B",
  defaults: {
    name: "Slack",
  },
  inputs: ["main"],
  outputs: ["main"],
  credentials: [
    {
      name: "slack",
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
      description: "Select Slack credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["slack"],
    },
    {
      displayName: "Resource",
      name: "resource",
      type: "options",
      default: "message",
      options: [
        {
          name: "Message",
          value: "message",
          description: "Send and manage messages",
        },
        {
          name: "Channel",
          value: "channel",
          description: "Manage channels",
        },
        {
          name: "File",
          value: "file",
          description: "Upload and manage files",
        },
        {
          name: "User",
          value: "user",
          description: "Get user information",
        },
      ],
      description: "The resource to operate on",
    },

    // Message Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["message"],
        },
      },
      default: "post",
      options: [
        {
          name: "Post",
          value: "post",
          description: "Post a message to a channel",
        },
        {
          name: "Update",
          value: "update",
          description: "Update an existing message",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a message",
        },
      ],
      description: "The operation to perform",
    },

    // Channel Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["channel"],
        },
      },
      default: "list",
      options: [
        {
          name: "List",
          value: "list",
          description: "List all channels",
        },
        {
          name: "Create",
          value: "create",
          description: "Create a new channel",
        },
        {
          name: "Archive",
          value: "archive",
          description: "Archive a channel",
        },
        {
          name: "Get Info",
          value: "info",
          description: "Get channel information",
        },
      ],
      description: "The operation to perform",
    },

    // File Operations
    {
      displayName: "Operation",
      name: "operation",
      displayOptions: {
        show: {
          resource: ["file"],
        },
      },
      type: "options",
      default: "upload",
      options: [
        {
          name: "Upload",
          value: "upload",
          description: "Upload a file",
        },
      ],
      description: "The operation to perform",
    },

    // User Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["user"],
        },
      },
      default: "info",
      options: [
        {
          name: "Get Info",
          value: "info",
          description: "Get user information",
        },
        {
          name: "List",
          value: "list",
          description: "List all users",
        },
      ],
      description: "The operation to perform",
    },

    // Message: Post
    {
      displayName: "Channel",
      name: "channel",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["post"],
        },
      },
      default: "",
      required: true,
      placeholder: "#general or C1234567890",
      description: "Channel name (with #) or channel ID",
    },
    {
      displayName: "Text",
      name: "text",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["post"],
        },
      },
      default: "",
      required: true,
      placeholder: "Hello from workflow!",
      description: "Message text to send",
    },
    {
      displayName: "Thread TS",
      name: "threadTs",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["post"],
        },
      },
      default: "",
      placeholder: "1234567890.123456",
      description: "Thread timestamp to reply to (optional)",
    },
    {
      displayName: "Blocks",
      name: "blocks",
      type: "json",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["post"],
        },
      },
      default: "",
      placeholder: '[{"type": "section", "text": {"type": "mrkdwn", "text": "Hello!"}}]',
      description: "Slack Block Kit JSON (optional, overrides text)",
    },

    // Message: Update
    {
      displayName: "Channel",
      name: "channelUpdate",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["update"],
        },
      },
      default: "",
      required: true,
      placeholder: "C1234567890",
      description: "Channel ID where the message exists",
    },
    {
      displayName: "Message Timestamp",
      name: "messageTs",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["update"],
        },
      },
      default: "",
      required: true,
      placeholder: "1234567890.123456",
      description: "Timestamp of the message to update",
    },
    {
      displayName: "Text",
      name: "textUpdate",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["update"],
        },
      },
      default: "",
      required: true,
      placeholder: "Updated message text",
      description: "New message text",
    },

    // Message: Delete
    {
      displayName: "Channel",
      name: "channelDelete",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["delete"],
        },
      },
      default: "",
      required: true,
      placeholder: "C1234567890",
      description: "Channel ID where the message exists",
    },
    {
      displayName: "Message Timestamp",
      name: "messageTsDelete",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["delete"],
        },
      },
      default: "",
      required: true,
      placeholder: "1234567890.123456",
      description: "Timestamp of the message to delete",
    },

    // Channel: Create
    {
      displayName: "Channel Name",
      name: "channelName",
      type: "string",
      displayOptions: {
        show: {
          resource: ["channel"],
          operation: ["create"],
        },
      },
      default: "",
      required: true,
      placeholder: "new-channel",
      description: "Name of the channel to create (lowercase, no spaces)",
    },
    {
      displayName: "Is Private",
      name: "isPrivate",
      type: "boolean",
      displayOptions: {
        show: {
          resource: ["channel"],
          operation: ["create"],
        },
      },
      default: false,
      description: "Whether to create a private channel",
    },

    // Channel: Archive & Info
    {
      displayName: "Channel ID",
      name: "channelId",
      type: "string",
      displayOptions: {
        show: {
          resource: ["channel"],
          operation: ["archive", "info"],
        },
      },
      default: "",
      required: true,
      placeholder: "C1234567890",
      description: "Channel ID",
    },

    // File: Upload
    {
      displayName: "Channels",
      name: "fileChannels",
      type: "string",
      displayOptions: {
        show: {
          resource: ["file"],
          operation: ["upload"],
        },
      },
      default: "",
      required: true,
      placeholder: "#general,#random",
      description: "Comma-separated channel names or IDs",
    },
    {
      displayName: "File Content",
      name: "fileContent",
      type: "string",
      displayOptions: {
        show: {
          resource: ["file"],
          operation: ["upload"],
        },
      },
      default: "",
      required: true,
      placeholder: "File content or base64 data",
      description: "File content to upload",
    },
    {
      displayName: "Filename",
      name: "filename",
      type: "string",
      displayOptions: {
        show: {
          resource: ["file"],
          operation: ["upload"],
        },
      },
      default: "",
      required: true,
      placeholder: "document.txt",
      description: "Name of the file",
    },
    {
      displayName: "Initial Comment",
      name: "initialComment",
      type: "string",
      displayOptions: {
        show: {
          resource: ["file"],
          operation: ["upload"],
        },
      },
      default: "",
      placeholder: "Here's the file!",
      description: "Optional comment to add with the file",
    },

    // User: Info
    {
      displayName: "User ID",
      name: "userId",
      type: "string",
      displayOptions: {
        show: {
          resource: ["user"],
          operation: ["info"],
        },
      },
      default: "",
      required: true,
      placeholder: "U1234567890",
      description: "User ID to get information about",
    },
  ],

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];

    // If no input items, create a default item
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

    // Get credentials
    const credentials = await this.getCredentials("slack");
    if (!credentials) {
      throw new Error("Slack credentials are required");
    }

    // Create Slack client
    const client = new WebClient(credentials.accessToken);

    // Get parameters
    const resource = this.getNodeParameter("resource");
    const operation = this.getNodeParameter("operation");

    // Process each input item
    for (const item of itemsToProcess) {
      try {
        const data = item.json || {};
        let result;

        // MESSAGE OPERATIONS
        if (resource === "message") {
          if (operation === "post") {
            const channel = this.getNodeParameter("channel");
            const text = this.getNodeParameter("text");
            const threadTs = this.getNodeParameter("threadTs");
            const blocksParam = this.getNodeParameter("blocks");

            const options = {
              channel: channel,
              text: text,
            };

            if (threadTs) {
              options.thread_ts = threadTs;
            }

            if (blocksParam) {
              try {
                options.blocks = typeof blocksParam === "string"
                  ? JSON.parse(blocksParam)
                  : blocksParam;
              } catch (e) {
                console.warn("Failed to parse blocks:", e.message);
              }
            }

            result = await client.chat.postMessage(options);
          } else if (operation === "update") {
            const channel = this.getNodeParameter("channelUpdate");
            const ts = this.getNodeParameter("messageTs");
            const text = this.getNodeParameter("textUpdate");

            result = await client.chat.update({
              channel: channel,
              ts: ts,
              text: text,
            });
          } else if (operation === "delete") {
            const channel = this.getNodeParameter("channelDelete");
            const ts = this.getNodeParameter("messageTsDelete");

            result = await client.chat.delete({
              channel: channel,
              ts: ts,
            });
          }
        }

        // CHANNEL OPERATIONS
        else if (resource === "channel") {
          if (operation === "list") {
            result = await client.conversations.list({
              types: "public_channel,private_channel",
            });
          } else if (operation === "create") {
            const name = this.getNodeParameter("channelName");
            const isPrivate = this.getNodeParameter("isPrivate");

            result = await client.conversations.create({
              name: name,
              is_private: isPrivate,
            });
          } else if (operation === "archive") {
            const channelId = this.getNodeParameter("channelId");

            result = await client.conversations.archive({
              channel: channelId,
            });
          } else if (operation === "info") {
            const channelId = this.getNodeParameter("channelId");

            result = await client.conversations.info({
              channel: channelId,
            });
          }
        }

        // FILE OPERATIONS
        else if (resource === "file") {
          if (operation === "upload") {
            const channels = this.getNodeParameter("fileChannels");
            const content = this.getNodeParameter("fileContent");
            const filename = this.getNodeParameter("filename");
            const initialComment = this.getNodeParameter("initialComment");

            const options = {
              channels: channels,
              content: content,
              filename: filename,
            };

            if (initialComment) {
              options.initial_comment = initialComment;
            }

            result = await client.files.uploadV2(options);
          }
        }

        // USER OPERATIONS
        else if (resource === "user") {
          if (operation === "info") {
            const userId = this.getNodeParameter("userId");

            result = await client.users.info({
              user: userId,
            });
          } else if (operation === "list") {
            result = await client.users.list();
          }
        }

        results.push({
          json: {
            success: true,
            resource: resource,
            operation: operation,
            data: result,
            ...data,
          },
        });
      } catch (error) {
        results.push({
          json: {
            success: false,
            resource: resource,
            operation: operation,
            error: error.message,
            errorData: error.data,
          },
        });
      }
    }

    return [{ main: results }];
  },
};

module.exports = SlackNode;
