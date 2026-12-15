/**
 * Notion API Credentials
 * Used for Notion operations
 */
const NotionApiCredentials = {
  name: "notionApi",
  displayName: "Notion API",
  documentationUrl: "https://developers.notion.com/docs/create-a-notion-integration",
  testable: true,
  properties: [
    {
      displayName: "Integration Token",
      name: "token",
      type: "password",
      default: "",
      required: true,
      placeholder: "secret_...",
      description: "Your Notion Integration Token",
    },
  ],

  /**
   * Test the Notion API connection
   */
  async test(data) {
    if (!data.token) {
      return {
        success: false,
        message: "Integration Token is required",
      };
    }

    if (!data.token.startsWith("secret_")) {
      return {
        success: false,
        message: "Invalid token format. Notion tokens should start with 'secret_'",
      };
    }

    try {
      const response = await fetch("https://api.notion.com/v1/users/me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${data.token}`,
          "Notion-Version": "2022-06-28",
        },
      });

      if (response.ok) {
        const user = await response.json();
        return {
          success: true,
          message: `Connected successfully as ${user.name || user.type}`,
        };
      } else if (response.status === 401) {
        return {
          success: false,
          message: "Invalid token. Please check your credentials.",
        };
      } else {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: `Connection failed: ${errorData.message || response.statusText}`,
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

module.exports = NotionApiCredentials;
