const SlackCredentials = {
  name: "slack",
  displayName: "Slack API",
  type: "credential",
  documentationUrl: "https://api.slack.com/authentication/token-types",
  testable: true,
  properties: [
    {
      displayName: "Access Token",
      name: "accessToken",
      type: "password",
      default: "",
      required: true,
      placeholder: "xoxb-your-bot-token",
      description: "Slack Bot User OAuth Token (starts with xoxb-)",
    },
  ],

  /**
   * Test the Slack API connection
   */
  async test(data) {
    if (!data.accessToken) {
      return {
        success: false,
        message: "Access token is required",
      };
    }

    try {
      const { WebClient } = require("@slack/web-api");
      const client = new WebClient(data.accessToken);

      // Test the connection by calling auth.test
      const response = await client.auth.test();

      return {
        success: true,
        message: `Connected successfully as ${response.user} in workspace ${response.team}`,
      };
    } catch (error) {
      if (error.data?.error === "invalid_auth") {
        return {
          success: false,
          message: "Invalid access token. Please check your token.",
        };
      } else if (error.data?.error === "token_revoked") {
        return {
          success: false,
          message: "Token has been revoked. Please generate a new token.",
        };
      } else if (error.data?.error === "account_inactive") {
        return {
          success: false,
          message: "Account is inactive.",
        };
      } else {
        return {
          success: false,
          message: `Connection failed: ${error.message || "Unknown error"}`,
        };
      }
    }
  },
};

module.exports = SlackCredentials;
