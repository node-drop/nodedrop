const SendGridCredentials = {
  name: "sendgrid",
  displayName: "SendGrid API",
  type: "credential",
  documentationUrl: "https://docs.sendgrid.com/for-developers/authentication",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "SG.xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      description: "SendGrid API Key (starts with SG.)",
    },
  ],

  /**
   * Test the SendGrid API connection
   */
  async test(data) {
    if (!data.apiKey) {
      return {
        success: false,
        message: "API key is required",
      };
    }

    try {
      const axios = require("axios");

      // Test the connection by calling the mail send endpoint with a test
      const response = await axios.get("https://api.sendgrid.com/v3/mail/settings/bounce_purge", {
        headers: {
          Authorization: `Bearer ${data.apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 10000,
      });

      return {
        success: true,
        message: "Connected successfully to SendGrid API",
      };
    } catch (error) {
      if (error.response?.status === 401) {
        return {
          success: false,
          message: "Invalid API key. Please check your SendGrid API key.",
        };
      } else if (error.response?.status === 403) {
        return {
          success: false,
          message: "Access forbidden. Check your API key permissions.",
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

module.exports = SendGridCredentials;
