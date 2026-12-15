/**
 * Slack OAuth2 Credential
 * This credential is automatically registered when the Slack node is loaded
 */

module.exports = {
  name: "slackOAuth2",
  displayName: "Slack OAuth2",
  description: "OAuth2 for Slack workspace - send messages, read channels, and more",
  icon: "💬",
  color: "#4A154B",
  testable: true,
  oauthProvider: "slack",

  properties: [
    {
      displayName: "Client ID",
      name: "clientId",
      type: "string",
      required: true,
      description: "OAuth Client ID from Slack App settings (Basic Information)",
      placeholder: "123456789012.123456789012",
    },
    {
      displayName: "Client Secret",
      name: "clientSecret",
      type: "password",
      required: true,
      description: "OAuth Client Secret from Slack App settings (Basic Information)",
      placeholder: "abc123def456...",
    },
    {
      displayName: "OAuth Redirect URL",
      name: "oauthCallbackUrl",
      type: "string",
      readonly: true,
      description: "Copy this URL and add it to 'Redirect URLs' in your Slack App OAuth settings",
      default: `${process.env.FRONTEND_URL || "http://localhost:3000"}/oauth/callback`,
    },
    {
      displayName: "Use Custom Scopes",
      name: "useCustomScopes",
      type: "boolean",
      default: false,
      description: "Enable to specify custom OAuth scopes",
    },
    {
      displayName: "Custom Scopes",
      name: "customScopes",
      type: "string",
      placeholder: "chat:write, channels:read, users:read",
      description: "Comma-separated list of Slack OAuth scopes",
      displayOptions: {
        show: {
          useCustomScopes: [true],
        },
      },
    },
  ],

  async test(data) {
    try {
      if (!data.clientId || !data.clientSecret) {
        return {
          success: false,
          message: "Client ID and client secret are required"
        };
      }

      if (!data.accessToken) {
        if (data.clientId.length < 10 || data.clientSecret.length < 10) {
          return {
            success: false,
            message: "Client ID or Client Secret appears to be invalid"
          };
        }
        return {
          success: true,
          message: "Credentials format is valid. Complete OAuth2 authorization to test the connection."
        };
      }

      const axios = require("axios");
      const response = await axios.post(
        "https://slack.com/api/auth.test",
        {},
        {
          headers: {
            Authorization: `Bearer ${data.accessToken}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );

      if (response.data.ok) {
        return {
          success: true,
          message: `Connected to ${response.data.team} as ${response.data.user}`
        };
      }

      return {
        success: false,
        message: response.data.error || "Connection test failed"
      };
    } catch (error) {
      if (error.response?.data?.error === "invalid_auth") {
        return {
          success: false,
          message: "Authentication failed. Please re-authorize with Slack."
        };
      } else if (error.response?.data?.error === "token_revoked") {
        return {
          success: false,
          message: "Token has been revoked. Please re-authorize with Slack."
        };
      }
      return {
        success: false,
        message: `Connection failed: ${error.message || "Unknown error"}`
      };
    }
  }
};
