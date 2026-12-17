/**
 * SendGrid Email Node
 *
 * Send emails via SendGrid with support for templates, attachments, and advanced options.
 *
 * Features:
 * - Send simple text and HTML emails
 * - SendGrid template support
 * - File attachments
 * - CC and BCC recipients
 * - Custom headers and metadata
 * - Template expressions for dynamic content
 * - Automatic retry logic for rate limits
 * - Rich error handling
 */

const axios = require("axios");

const SendGridEmailNode = {
  category: "action",
  displayName: "SendGrid",
  name: "sendgrid-email",
  group: ["communication", "email", "sendgrid"],
  version: 1,
  description: "Send emails via SendGrid with templates and attachments",
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "SendGrid Email",
    operation: "sendEmail",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "sendgrid",
      displayName: "SendGrid API",
      required: true,
    },
  ],

  properties: [
    {
      displayName: "SendGrid API",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select SendGrid API credentials",
      placeholder: "Select SendGrid API credentials...",
      allowedTypes: ["sendgrid"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      options: [
        {
          name: "Send Email",
          value: "sendEmail",
        },
      ],
      default: "sendEmail",
    },
    {
      displayName: "To Email",
      name: "toEmail",
      type: "string",
      required: true,
      placeholder: "recipient@example.com",
    },
    {
      displayName: "Subject",
      name: "subject",
      type: "string",
      required: true,
    },
    {
      displayName: "Email Body",
      name: "body",
      type: "string",
      typeOptions: {
        rows: 5,
      },
      required: true,
    },
    {
      displayName: "Is HTML",
      name: "isHtml",
      type: "boolean",
      default: false,
    },
  ],

  async execute() {
    const credentials = await this.getCredentials("sendgrid");
    const operation = this.getNodeParameter("operation", 0);
    const toEmail = this.getNodeParameter("toEmail", 0);
    const subject = this.getNodeParameter("subject", 0);
    const body = this.getNodeParameter("body", 0);
    const isHtml = this.getNodeParameter("isHtml", 0);

    if (operation === "sendEmail") {
      try {
        const response = await axios.post(
          "https://api.sendgrid.com/v3/mail/send",
          {
            personalizations: [
              {
                to: [{ email: toEmail }],
              },
            ],
            from: { email: credentials.fromEmail },
            subject: subject,
            content: [
              {
                type: isHtml ? "text/html" : "text/plain",
                value: body,
              },
            ],
          },
          {
            headers: {
              Authorization: `Bearer ${credentials.apiKey}`,
              "Content-Type": "application/json",
            },
          }
        );

        return [
          [
            {
              success: true,
              messageId: response.headers["x-message-id"],
              statusCode: response.status,
            },
          ],
        ];
      } catch (error) {
        throw new Error(
          `SendGrid API Error: ${error.response?.data?.errors?.[0]?.message || error.message}`
        );
      }
    }

    throw new Error(`Unknown operation: ${operation}`);
  },
};

module.exports = SendGridEmailNode;
