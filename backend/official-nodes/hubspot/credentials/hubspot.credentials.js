/**
 * HubSpot API Credentials
 *
 * Supports HubSpot API key authentication
 */

const HubSpotCredentials = {
  name: "hubspot",
  displayName: "HubSpot API",
  type: "credential",
  documentationUrl: "https://developers.hubspot.com/docs/api/overview",
  testable: true,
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
      description: "Your HubSpot API key. Get it from https://app.hubspot.com/l/api-key",
      placeholder: "pat-na1-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    },
  ],

  /**
   * Test the HubSpot API connection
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

      // Test the connection by calling the HubSpot API
      const response = await axios.get(
        "https://api.hubapi.com/crm/v3/objects/contacts?limit=1",
        {
          headers: {
            Authorization: `Bearer ${data.apiKey}`,
            "Content-Type": "application/json",
          },
          timeout: 5000,
        }
      );

      if (response.status === 200) {
        return {
          success: true,
          message: "Connected successfully to HubSpot API",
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
          message: "Cannot connect to HubSpot API. Please check your internet connection.",
        };
      } else if (error.code === "ETIMEDOUT") {
        return {
          success: false,
          message: "Connection timeout. HubSpot API is not responding.",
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

module.exports = HubSpotCredentials;
