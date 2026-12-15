/**
 * WhatsApp Business API Credentials
 *
 * Requires a Meta Business account with WhatsApp Business API access.
 * Get your credentials from: https://developers.facebook.com/apps/
 */

const axios = require("axios");

const WhatsAppCredentials = {
  name: "whatsapp",
  displayName: "WhatsApp Business API",
  type: "credential",
  documentationUrl: "https://developers.facebook.com/docs/whatsapp/cloud-api/get-started",
  testable: true,
  properties: [
    {
      displayName: "Access Token",
      name: "accessToken",
      type: "password",
      default: "",
      required: true,
      placeholder: "EAAxxxxxxx...",
      description: "Permanent or temporary access token from Meta Developer Portal",
    },
    {
      displayName: "Phone Number ID",
      name: "phoneNumberId",
      type: "string",
      default: "",
      required: true,
      placeholder: "1234567890123456",
      description: "WhatsApp Business Phone Number ID from Meta Developer Portal",
    },
    {
      displayName: "Business Account ID",
      name: "businessAccountId",
      type: "string",
      default: "",
      required: false,
      placeholder: "1234567890123456",
      description: "WhatsApp Business Account ID (optional, for advanced features)",
    },
    {
      displayName: "API Version",
      name: "apiVersion",
      type: "string",
      default: "v18.0",
      required: false,
      placeholder: "v18.0",
      description: "Graph API version to use (default: v18.0)",
    },
  ],

  /**
   * Test the WhatsApp Business API connection
   */
  async test(data) {
    if (!data.accessToken) {
      return {
        success: false,
        message: "Access token is required",
      };
    }

    if (!data.phoneNumberId) {
      return {
        success: false,
        message: "Phone Number ID is required",
      };
    }

    try {
      const apiVersion = data.apiVersion || "v18.0";
      const response = await axios.get(
        `https://graph.facebook.com/${apiVersion}/${data.phoneNumberId}`,
        {
          headers: {
            Authorization: `Bearer ${data.accessToken}`,
          },
          timeout: 10000,
        }
      );

      const phoneData = response.data;
      return {
        success: true,
        message: `Connected successfully. Phone: ${phoneData.display_phone_number || phoneData.verified_name || data.phoneNumberId}`,
      };
    } catch (error) {
      const errorData = error.response?.data?.error;

      if (errorData) {
        if (errorData.code === 190) {
          return {
            success: false,
            message: "Invalid or expired access token. Please generate a new token.",
          };
        }
        if (errorData.code === 100) {
          return {
            success: false,
            message: "Invalid Phone Number ID. Please check your configuration.",
          };
        }
        return {
          success: false,
          message: `API Error: ${errorData.message || "Unknown error"}`,
        };
      }

      return {
        success: false,
        message: `Connection failed: ${error.message || "Unknown error"}`,
      };
    }
  },
};

module.exports = WhatsAppCredentials;
