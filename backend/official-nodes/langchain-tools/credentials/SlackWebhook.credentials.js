/**
 * Slack Webhook Credentials
 * Used for sending messages to Slack
 */
const SlackWebhookCredentials = {
  name: "slackWebhook",
  displayName: "Slack Webhook",
  documentationUrl: "https://api.slack.com/messaging/webhooks",
  testable: true,
  properties: [
    {
      displayName: "Webhook URL",
      name: "webhookUrl",
      type: "password",
      default: "",
      required: true,
      placeholder: "https://hooks.slack.com/services/...",
      description: "Your Slack Incoming Webhook URL",
    },
  ],

  /**
   * Test the Slack webhook connection
   */
  async test(data) {
    if (!data.webhookUrl) {
      return {
        success: false,
        message: "Webhook URL is required",
      };
    }

    if (!data.webhookUrl.startsWith("https://hooks.slack.com/")) {
      return {
        success: false,
        message: "Invalid webhook URL format. Should start with 'https://hooks.slack.com/'",
      };
    }

    try {
      const response = await fetch(data.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: "Test connection from NodeDrop AI Agent",
        }),
      });

      if (response.ok) {
        return {
          success: true,
          message: "Connected successfully. Test message sent to Slack.",
        };
      } else {
        const errorText = await response.text().catch(() => "");
        return {
          success: false,
          message: `Connection failed: ${errorText || response.statusText}`,
        };
      }
    } catch (error) {
      return {
        success: false,
        message: `Connection failed: ${error.message || "Unknown error"}`,
      };
    }
  },
};

module.exports = SlackWebhookCredentials;
