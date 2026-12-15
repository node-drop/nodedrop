const { google } = require("googleapis");

const GmailToolNode = {
  category: "tool",
  displayName: "Gmail Tool",
  name: "gmail-tool",
  group: ["ai", "tool", "gmail"],
  version: 1,
  description: "Allow AI Agent to interact with Gmail",
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Gmail Tool",
  },
  inputs: [],
  outputs: ["tool"],
  credentials: [
    {
      name: "googleOAuth2",
      displayName: "Gmail Account",
      properties: [
        {
          name: "services",
          value: "gmail", // Gmail-only scopes (limited access)
        },
      ],
    },
    {
      name: "googleOAuth2",
      displayName: "Google Account",
      properties: [
        {
          name: "services",
          value: "all", // Full Google account access (all scopes)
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
      allowedTypes: ["googleOAuth2","googleOAuth2"],
    },
  ],

  getDefinition() {
    return {
      name: "gmail",
      description: "Interact with Gmail to send emails, search messages, and read email content. Use 'search_emails' to find emails (returns up to 5 emails with their IDs), then use 'get_email' with a messageId to read the full content of a specific email.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["send_email", "search_emails", "get_email"],
            description: "The action to perform: 'send_email' to send a new email, 'search_emails' to find emails (returns list with IDs), 'get_email' to read full content of a specific email using its messageId",
          },
          to: {
            type: "string",
            description: "Recipient email address (required for send_email action)",
          },
          subject: {
            type: "string",
            description: "Email subject (required for send_email action)",
          },
          body: {
            type: "string",
            description: "Email body content (required for send_email action)",
          },
          query: {
            type: "string",
            description: "Gmail search query for search_emails action. Examples: 'is:unread' for unread emails, 'from:boss@company.com', 'subject:report'. Leave empty to get recent emails. Returns up to 5 results with message IDs.",
          },
          messageId: {
            type: "string",
            description: "The message ID to retrieve (required for get_email action). Get this ID from search_emails results.",
          },
        },
        required: ["action"],
      },
    };
  },

  async executeTool(args) {
    try {
      // Get credentials (try Gmail-specific first, then fall back to generic Google OAuth2)
      let credentials;
      try {
        credentials = await this.getCredentials("gmailOAuth2");
      } catch (error) {
        credentials = await this.getCredentials("googleOAuth2");
      }
      if (!credentials) {
        return {
          success: false,
          error: "Gmail OAuth2 or Google OAuth2 credentials are required",
        };
      }

      const auth = new google.auth.OAuth2(
        credentials.clientId,
        credentials.clientSecret
      );
      auth.setCredentials({
        access_token: credentials.accessToken,
        refresh_token: credentials.refreshToken,
      });

      const gmail = google.gmail({ version: "v1", auth });

      if (args.action === "send_email") {
        if (!args.to || !args.subject || !args.body) {
          return {
            success: false,
            error: "Missing required parameters for send_email: to, subject, body",
          };
        }

        const emailLines = [];
        emailLines.push(`To: ${args.to}`);
        emailLines.push(`Subject: ${args.subject}`);
        emailLines.push("Content-Type: text/html; charset=utf-8");
        emailLines.push("MIME-Version: 1.0");
        emailLines.push("");
        emailLines.push(args.body);

        const email = emailLines.join("\r\n");
        const encodedEmail = Buffer.from(email)
          .toString("base64")
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");

        const response = await gmail.users.messages.send({
          userId: "me",
          requestBody: {
            raw: encodedEmail,
          },
        });

        return {
          success: true,
          data: {
            messageId: response.data.id,
            threadId: response.data.threadId,
            status: "sent",
          },
        };
      } else if (args.action === "search_emails") {
        const query = args.query || "is:unread";
        const response = await gmail.users.messages.list({
          userId: "me",
          q: query,
          maxResults: 5,
        });

        const messages = response.data.messages || [];
        const summaries = [];

        for (const msg of messages) {
          const details = await gmail.users.messages.get({
            userId: "me",
            id: msg.id,
            format: "metadata",
            metadataHeaders: ["Subject", "From", "Date"],
          });

          const headers = details.data.payload.headers;
          summaries.push({
            id: msg.id,
            snippet: details.data.snippet,
            subject: headers.find(h => h.name === "Subject")?.value,
            from: headers.find(h => h.name === "From")?.value,
            date: headers.find(h => h.name === "Date")?.value,
          });
        }

        return {
          success: true,
          data: {
            messages: summaries,
            count: summaries.length,
          },
        };
      } else if (args.action === "get_email") {
        if (!args.messageId) {
          return {
            success: false,
            error: "Missing required parameter for get_email: messageId",
          };
        }

        const response = await gmail.users.messages.get({
          userId: "me",
          id: args.messageId,
        });

        const payload = response.data.payload;
        let body = "";
        if (payload.body && payload.body.data) {
          body = Buffer.from(payload.body.data, "base64").toString("utf-8");
        } else if (payload.parts) {
          const textPart = payload.parts.find((p) => p.mimeType === "text/plain");
          if (textPart && textPart.body.data) {
            body = Buffer.from(textPart.body.data, "base64").toString("utf-8");
          }
        }

        return {
          success: true,
          data: {
            id: response.data.id,
            snippet: response.data.snippet,
            body: body,
            headers: payload.headers,
          },
        };
      } else {
        return {
          success: false,
          error: `Unknown action: ${args.action}`,
        };
      }
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  },

  execute: async function () {
    throw new Error(
      "Gmail Tool is a service node and should not be executed directly. Connect it to an AI Agent node."
    );
  },
};

module.exports = GmailToolNode;
