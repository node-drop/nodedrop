const { google } = require("googleapis");

const GmailTriggerNode = {
  displayName: "Gmail Trigger",
  name: "gmailTrigger",
  group: ["trigger", "gmail"],
  category: "trigger",
  triggerType: "polling",
  version: 1,
  description: "Triggers workflow when new emails arrive",
  icon: "file:icon.svg",
  color: "#eee",
  executionCapability: "trigger",
  defaults: {
    pollInterval: 60,
    filters: [],
  },
  inputs: [],
  outputs: ["main"],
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
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Google credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["googleOAuth2"],
    },
    {
      displayName: "Poll Interval (seconds)",
      name: "pollInterval",
      type: "number",
      required: false,
      default: 60,
      description: "How often to check for new emails (min 10s)",
    },
    {
      displayName: "Label",
      name: "labelIds",
      type: "string",
      default: "INBOX",
      description: "Label to monitor (e.g., INBOX, UNREAD, IMPORTANT)",
      placeholder: "INBOX",
    },
    {
      displayName: "Include Spam/Trash",
      name: "includeSpamTrash",
      type: "boolean",
      default: false,
      description: "Include messages from Spam and Trash",
    },
    {
      displayName: "Mark as Read",
      name: "markAsRead",
      type: "boolean",
      default: false,
      description: "Mark processed emails as read",
    },
    {
      displayName: "Query",
      name: "q",
      type: "string",
      default: "is:unread",
      description: "Gmail search query to filter emails",
      placeholder: "from:boss@example.com",
    },
    {
      displayName: "From Email",
      name: "fromEmail",
      type: "string",
      default: "",
      description: "Filter by sender email address",
      placeholder: "boss@example.com",
    },
    {
      displayName: "Subject Contains",
      name: "subjectContains",
      type: "string",
      default: "",
      description: "Filter by text in subject line",
      placeholder: "invoice",
    },
    {
      displayName: "Max Results",
      name: "maxResults",
      type: "number",
      default: 10,
      description: "Maximum number of emails to fetch per poll (1-100)",
      placeholder: "10",
    },
    {
      displayName: "Quick Filters",
      name: "quickFilters",
      type: "options",
      default: "none",
      description: "Common query shortcuts (will be added to your query)",
      placeholder: "Select a filter...",
      options: [
        { name: "None", value: "none" },
        { name: "Has Attachment", value: "has:attachment" },
        { name: "Is Important", value: "is:important" },
        { name: "Is Starred", value: "is:starred" },
        { name: "Newer Than 1 Day", value: "newer_than:1d" },
        { name: "Newer Than 7 Days", value: "newer_than:7d" },
        { name: "Older Than 1 Day", value: "older_than:1d" },
        { name: "Older Than 7 Days", value: "older_than:7d" },
      ],
    },
  ],

  async execute(inputData) {
    const credentials = await this.getCredentials("googleOAuth2");
    if (!credentials) {
      throw new Error("Google OAuth2 credentials are required");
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

    // In a real polling trigger, we would have state (lastHistoryId or lastTime).
    // Since we don't have easy access to persistent state here, we'll rely on the 'q' filter (e.g. is:unread)
    // or just fetch the latest messages.
    // If this is run by a scheduler, it will fetch messages matching the query.

    let q = this.getNodeParameter("q") || "is:unread";
    const fromEmail = this.getNodeParameter("fromEmail");
    const subjectContains = this.getNodeParameter("subjectContains");
    const quickFilter = this.getNodeParameter("quickFilters");
    const labelIds = (this.getNodeParameter("labelIds") || "INBOX").split(",").map(l => l.trim());
    const includeSpamTrash = this.getNodeParameter("includeSpamTrash");
    const markAsRead = this.getNodeParameter("markAsRead");
    const maxResults = this.getNodeParameter("maxResults") || 10;

    // Build query from filters
    if (fromEmail) {
      q = q ? `${q} from:${fromEmail}` : `from:${fromEmail}`;
    }
    if (subjectContains) {
      q = q ? `${q} subject:${subjectContains}` : `subject:${subjectContains}`;
    }
    if (quickFilter && quickFilter !== "none") {
      q = q ? `${q} ${quickFilter}` : quickFilter;
    }

    // List messages
    const response = await gmail.users.messages.list({
      userId: "me",
      q: q,
      labelIds: labelIds,
      includeSpamTrash: includeSpamTrash,
      maxResults: Math.min(Math.max(1, maxResults), 100), // Clamp between 1-100
    });

    const messages = response.data.messages || [];
    const results = [];

    for (const message of messages) {
      // Get full message details
      const msgDetails = await gmail.users.messages.get({
        userId: "me",
        id: message.id,
      });

      const payload = msgDetails.data.payload;
      const headers = payload.headers;
      const subject = headers.find((h) => h.name === "Subject")?.value;
      const from = headers.find((h) => h.name === "From")?.value;
      const to = headers.find((h) => h.name === "To")?.value;
      const date = headers.find((h) => h.name === "Date")?.value;

      let body = "";
      if (payload.body && payload.body.data) {
        body = Buffer.from(payload.body.data, "base64").toString("utf-8");
      } else if (payload.parts) {
        // Simple part handling
        const textPart = payload.parts.find((p) => p.mimeType === "text/plain");
        if (textPart && textPart.body.data) {
          body = Buffer.from(textPart.body.data, "base64").toString("utf-8");
        }
      }

      results.push({
        json: {
          id: message.id,
          threadId: message.threadId,
          snippet: msgDetails.data.snippet,
          subject,
          from,
          to,
          date,
          body,
          labelIds: msgDetails.data.labelIds,
        },
      });

      // Mark as read if requested
      if (markAsRead) {
        await gmail.users.messages.batchModify({
          userId: "me",
          requestBody: {
            ids: [message.id],
            removeLabelIds: ["UNREAD"],
          },
        });
      }
    }

    return [{ main: results }];
  },
};

module.exports = GmailTriggerNode;
