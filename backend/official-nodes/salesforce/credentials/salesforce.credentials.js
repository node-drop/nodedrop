/**
 * Salesforce API Credentials
 *
 * Supports Salesforce OAuth2 and API key authentication
 */

const SalesforceCredentials = {
  name: "salesforce",
  displayName: "Salesforce API",
  type: "credential",
  documentationUrl: "https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/",
  icon: "file:icon.svg",
  color: "#eee",
  testable: true,
  properties: [
    {
      displayName: "Authentication Type",
      name: "authenticationType",
      type: "options",
      required: true,
      default: "oauth2",
      description: "Choose authentication method",
      options: [
        {
          name: "OAuth2",
          value: "oauth2",
          description: "OAuth2 authentication",
        },
        {
          name: "API Key",
          value: "apiKey",
          description: "API key authentication",
        },
      ],
    },
    {
      displayName: "Instance URL",
      name: "instanceUrl",
      type: "string",
      required: true,
      default: "",
      placeholder: "https://your-instance.salesforce.com",
      description: "Your Salesforce instance URL",
      displayOptions: {
        show: {
          authenticationType: ["oauth2", "apiKey"],
        },
      },
    },
    {
      displayName: "Client ID",
      name: "clientId",
      type: "password",
      required: true,
      default: "",
      placeholder: "Your OAuth2 Client ID",
      description: "OAuth2 Client ID from your Salesforce connected app",
      displayOptions: {
        show: {
          authenticationType: ["oauth2"],
        },
      },
    },
    {
      displayName: "Client Secret",
      name: "clientSecret",
      type: "password",
      required: true,
      default: "",
      placeholder: "Your OAuth2 Client Secret",
      description: "OAuth2 Client Secret from your Salesforce connected app",
      displayOptions: {
        show: {
          authenticationType: ["oauth2"],
        },
      },
    },
    {
      displayName: "Username",
      name: "username",
      type: "string",
      required: true,
      default: "",
      placeholder: "your-email@example.com",
      description: "Salesforce username",
      displayOptions: {
        show: {
          authenticationType: ["oauth2"],
        },
      },
    },
    {
      displayName: "Password",
      name: "password",
      type: "password",
      required: true,
      default: "",
      placeholder: "Your Salesforce password",
      description: "Salesforce password",
      displayOptions: {
        show: {
          authenticationType: ["oauth2"],
        },
      },
    },
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      required: true,
      default: "",
      placeholder: "Your API Key",
      description: "Salesforce API key for authentication",
      displayOptions: {
        show: {
          authenticationType: ["apiKey"],
        },
      },
    },
  ],

  /**
   * Test the Salesforce API connection
   */
  async test(data) {
    if (!data.instanceUrl) {
      return {
        success: false,
        message: "Instance URL is required",
      };
    }

    try {
      const axios = require("axios");
      let headers = {
        "Content-Type": "application/json",
      };

      if (data.authenticationType === "oauth2") {
        if (!data.clientId || !data.clientSecret || !data.username || !data.password) {
          return {
            success: false,
            message: "OAuth2 credentials are incomplete",
          };
        }

        // Get OAuth2 token
        const tokenResponse = await axios.post(
          `${data.instanceUrl}/services/oauth2/token`,
          {
            grant_type: "password",
            client_id: data.clientId,
            client_secret: data.clientSecret,
            username: data.username,
            password: data.password,
          },
          { timeout: 5000 }
        );

        headers.Authorization = `Bearer ${tokenResponse.data.access_token}`;
      } else if (data.authenticationType === "apiKey") {
        if (!data.apiKey) {
          return {
            success: false,
            message: "API key is required",
          };
        }
        headers.Authorization = `Bearer ${data.apiKey}`;
      }

      // Test the connection by calling the Salesforce API
      const response = await axios.get(
        `${data.instanceUrl}/services/data/v57.0/sobjects/Account/describe`,
        {
          headers,
          timeout: 5000,
        }
      );

      if (response.status === 200) {
        return {
          success: true,
          message: "Connected successfully to Salesforce API",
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
          message: "Invalid credentials. Please check your authentication details.",
        };
      } else if (error.response?.status === 403) {
        return {
          success: false,
          message: "Access forbidden. Check your API permissions.",
        };
      } else if (error.code === "ECONNREFUSED") {
        return {
          success: false,
          message: "Cannot connect to Salesforce. Please check your instance URL.",
        };
      } else if (error.code === "ETIMEDOUT") {
        return {
          success: false,
          message: "Connection timeout. Salesforce is not responding.",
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

module.exports = SalesforceCredentials;
