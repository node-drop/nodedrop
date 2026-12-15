/**
 * Hunter.io API Credentials
 *
 * Supports Hunter.io API key authentication
 */

const HunterCredentials = {
  name: "hunter",
  displayName: "Hunter.io API",
  documentationUrl: "https://hunter.io/api-documentation",
  testable: true,
  icon: "file:icon.svg",
  color: "#eee",
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      typeOptions: {
        password: true,
      },
      required: true,
      default: "",
      description: "Your Hunter.io API key. Get it from https://app.hunter.io/account/settings",
      placeholder: "your-api-key-here",
    },
  ],

  /**
   * Test the Hunter.io API connection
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

      // Test the connection by calling the Hunter.io API
      const response = await axios.get(
        "https://api.hunter.io/v2/account",
        {
          params: {
            domain: "hunter.io",
            api_key: data.apiKey,
          },
          timeout: 5000,
        }
      );

      if (response.status === 200) {
        return {
          success: true,
          message: "Connected successfully to Hunter.io API",
        };
      }

      return {
        success: false,
        message: "Connection test failed",
      };
    } catch (error) {
      if (error.response?.status === 401) {
        return {
          success: false,
          message: "Invalid API key. Please check your credentials.",
        };
      } else if (error.response?.status === 403) {
        return {
          success: false,
          message: "Access forbidden. Check your API key permissions.",
        };
      } else if (error.code === "ECONNREFUSED") {
        return {
          success: false,
          message: "Cannot connect to Hunter.io API. Please check your internet connection.",
        };
      } else if (error.code === "ETIMEDOUT") {
        return {
          success: false,
          message: "Connection timeout. Hunter.io API is not responding.",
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

module.exports = HunterCredentials;
