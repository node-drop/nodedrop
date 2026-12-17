const { google } = require("googleapis");

const GmailNode = {
  displayName: "Gmail",
  name: "gmail",
  group: ["communication", "google"],
  version: 1,
  description: "Interact with Gmail - send, read, and manage emails",
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Gmail",
  },
  inputs: ["main"],
  outputs: ["main"],

  // Define credentials this node can use
  credentials: [
    {
      name: "googleOAuth2",
      displayName: "Gmail Account",
      properties: [
        {
          name: "services",
          value: "gmail", // Suggest Gmail service for this node
        },
      ],
    },
  ],

  properties: [
    {
      displayName: "Gmail Account",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Google OAuth2 credentials with Gmail access",
      placeholder: "Select Google OAuth2 credentials...",
      allowedTypes: ["googleOAuth2"],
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
          description: "Send and manage emails",
        },
        {
          name: "Thread",
          value: "thread",
          description: "Manage email threads",
        },
        {
          name: "Label",
          value: "label",
          description: "Manage labels",
        },
        {
          name: "Profile",
          value: "profile",
          description: "Get user profile",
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
      default: "send",
      options: [
        {
          name: "Send",
          value: "send",
          description: "Send an email",
        },
        {
          name: "Create Draft",
          value: "createDraft",
          description: "Create a draft email",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a specific message",
        },
        {
          name: "List",
          value: "list",
          description: "List messages",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a message",
        },
        {
          name: "Trash",
          value: "trash",
          description: "Move a message to trash",
        },
        {
          name: "Untrash",
          value: "untrash",
          description: "Remove a message from trash",
        },
      ],
      description: "The operation to perform",
    },

    // Thread Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["thread"],
        },
      },
      default: "list",
      options: [
        {
          name: "List",
          value: "list",
          description: "List threads",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a specific thread",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a thread",
        },
        {
          name: "Trash",
          value: "trash",
          description: "Move a thread to trash",
        },
        {
          name: "Untrash",
          value: "untrash",
          description: "Remove a thread from trash",
        },
      ],
      description: "The operation to perform",
    },

    // Label Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["label"],
        },
      },
      default: "list",
      options: [
        {
          name: "List",
          value: "list",
          description: "List all labels",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a specific label",
        },
        {
          name: "Create",
          value: "create",
          description: "Create a new label",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a label",
        },
      ],
      description: "The operation to perform",
    },

    // Profile Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      displayOptions: {
        show: {
          resource: ["profile"],
        },
      },
      default: "get",
      options: [
        {
          name: "Get",
          value: "get",
          description: "Get user profile",
        },
      ],
      description: "The operation to perform",
    },

    // Message: Send/Draft
    {
      displayName: "To",
      name: "to",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["send", "createDraft"],
        },
      },
      default: "",
      placeholder: "recipient@example.com",
      description: "Email recipients (comma separated)",
    },
    {
      displayName: "Subject",
      name: "subject",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["send", "createDraft"],
        },
      },
      default: "",
      placeholder: "Hello",
      description: "Email subject",
    },
    {
      displayName: "Message",
      name: "message",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["send", "createDraft"],
        },
      },
      default: "",
      typeOptions: {
        rows: 5,
      },
      placeholder: "Email content...",
      description: "Email body (HTML or text)",
    },
    {
      displayName: "Cc",
      name: "cc",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["send", "createDraft"],
        },
      },
      default: "",
      placeholder: "cc@example.com",
      description: "Cc recipients (comma separated)",
    },
    {
      displayName: "Bcc",
      name: "bcc",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message"],
          operation: ["send", "createDraft"],
        },
      },
      default: "",
      placeholder: "bcc@example.com",
      description: "Bcc recipients (comma separated)",
    },

    // Message/Thread: Get/Delete/Trash/Untrash
    {
      displayName: "ID",
      name: "id",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message", "thread", "label"],
          operation: ["get", "delete", "trash", "untrash"],
        },
      },
      default: "",
      required: true,
      description: "ID of the resource",
    },

    // Message/Thread: List
    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      displayOptions: {
        show: {
          resource: ["message", "thread"],
          operation: ["list"],
        },
      },
      default: 10,
      description: "Max number of results to return",
    },
    {
      displayName: "Query",
      name: "query",
      type: "string",
      displayOptions: {
        show: {
          resource: ["message", "thread"],
          operation: ["list"],
        },
      },
      default: "",
      placeholder: "is:unread",
      description: "Gmail search query",
    },
    {
      displayName: "Include Spam/Trash",
      name: "includeSpamTrash",
      type: "boolean",
      displayOptions: {
        show: {
          resource: ["message", "thread"],
          operation: ["list"],
        },
      },
      default: false,
      description: "Include messages from Spam and Trash",
    },

    // Label: Create
    {
      displayName: "Label Name",
      name: "labelName",
      type: "string",
      displayOptions: {
        show: {
          resource: ["label"],
          operation: ["create"],
        },
      },
      default: "",
      required: true,
      description: "Name of the new label",
    },
  ],

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

    // Get Google OAuth2 credentials with automatic token refresh
    const credentials = await this.getCredentials("googleOAuth2");
    if (!credentials) {
      throw new Error("Google OAuth2 credentials are required. Please configure Gmail scopes in your Google OAuth2 credential.");
    }

    // Create Auth with automatic token refresh
    const auth = new google.auth.OAuth2(
      credentials.clientId,
      credentials.clientSecret
    );
    auth.setCredentials({
      access_token: credentials.accessToken,
      refresh_token: credentials.refreshToken,
    });

    const gmail = google.gmail({ version: "v1", auth });

    const resource = this.getNodeParameter("resource");
    const operation = this.getNodeParameter("operation");

    for (const item of itemsToProcess) {
      try {
        let result;

        if (resource === "message") {
          if (operation === "send" || operation === "createDraft") {
            const to = this.getNodeParameter("to");
            const subject = this.getNodeParameter("subject");
            const message = this.getNodeParameter("message");
            const cc = this.getNodeParameter("cc");
            const bcc = this.getNodeParameter("bcc");

            const emailLines = [];
            emailLines.push(`To: ${to}`);
            if (cc) emailLines.push(`Cc: ${cc}`);
            if (bcc) emailLines.push(`Bcc: ${bcc}`);
            emailLines.push(`Subject: ${subject}`);
            emailLines.push("Content-Type: text/html; charset=utf-8");
            emailLines.push("MIME-Version: 1.0");
            emailLines.push("");
            emailLines.push(message);

            const email = emailLines.join("\r\n");
            const encodedEmail = Buffer.from(email)
              .toString("base64")
              .replace(/\+/g, "-")
              .replace(/\//g, "_")
              .replace(/=+$/, "");

            if (operation === "send") {
              const response = await gmail.users.messages.send({
                userId: "me",
                requestBody: {
                  raw: encodedEmail,
                },
              });
              result = response.data;
            } else {
              const response = await gmail.users.drafts.create({
                userId: "me",
                requestBody: {
                  message: {
                    raw: encodedEmail,
                  },
                },
              });
              result = response.data;
            }
          } else if (operation === "get") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.messages.get({
              userId: "me",
              id: id,
            });
            result = response.data;
          } else if (operation === "list") {
            const limit = this.getNodeParameter("limit");
            const query = this.getNodeParameter("query");
            const includeSpamTrash = this.getNodeParameter("includeSpamTrash");

            const response = await gmail.users.messages.list({
              userId: "me",
              maxResults: limit,
              q: query,
              includeSpamTrash: includeSpamTrash,
            });
            result = response.data;
          } else if (operation === "delete") {
            const id = this.getNodeParameter("id");
            await gmail.users.messages.delete({
              userId: "me",
              id: id,
            });
            result = { success: true, id };
          } else if (operation === "trash") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.messages.trash({
              userId: "me",
              id: id,
            });
            result = response.data;
          } else if (operation === "untrash") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.messages.untrash({
              userId: "me",
              id: id,
            });
            result = response.data;
          }
        } else if (resource === "thread") {
          if (operation === "list") {
            const limit = this.getNodeParameter("limit");
            const query = this.getNodeParameter("query");
            const includeSpamTrash = this.getNodeParameter("includeSpamTrash");

            const response = await gmail.users.threads.list({
              userId: "me",
              maxResults: limit,
              q: query,
              includeSpamTrash: includeSpamTrash,
            });
            result = response.data;
          } else if (operation === "get") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.threads.get({
              userId: "me",
              id: id,
            });
            result = response.data;
          } else if (operation === "delete") {
            const id = this.getNodeParameter("id");
            await gmail.users.threads.delete({
              userId: "me",
              id: id,
            });
            result = { success: true, id };
          } else if (operation === "trash") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.threads.trash({
              userId: "me",
              id: id,
            });
            result = response.data;
          } else if (operation === "untrash") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.threads.untrash({
              userId: "me",
              id: id,
            });
            result = response.data;
          }
        } else if (resource === "label") {
          if (operation === "list") {
            const response = await gmail.users.labels.list({
              userId: "me",
            });
            result = response.data;
          } else if (operation === "get") {
            const id = this.getNodeParameter("id");
            const response = await gmail.users.labels.get({
              userId: "me",
              id: id,
            });
            result = response.data;
          } else if (operation === "create") {
            const name = this.getNodeParameter("labelName");
            const response = await gmail.users.labels.create({
              userId: "me",
              requestBody: {
                name: name,
              },
            });
            result = response.data;
          } else if (operation === "delete") {
            const id = this.getNodeParameter("id");
            await gmail.users.labels.delete({
              userId: "me",
              id: id,
            });
            result = { success: true, id };
          }
        } else if (resource === "profile") {
          const response = await gmail.users.getProfile({
            userId: "me",
          });
          result = response.data;
        }

        results.push({
          json: {
            success: true,
            resource,
            operation,
            data: result,
          },
        });
      } catch (error) {
        results.push({
          json: {
            success: false,
            resource,
            operation,
            error: error.message,
          },
        });
      }
    }

    return [{ main: results }];
  },
};

module.exports = GmailNode;
