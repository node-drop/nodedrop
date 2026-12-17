/**
 * Brave Search API Credentials
 * Used for Brave Search operations
 */
const BraveSearchCredentials = {
  name: "braveSearch",
  displayName: "Brave Search",
  documentationUrl: "https://brave.com/search/api/",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "Your Brave Search API key",
      description: "Your Brave Search API key",
    },
  ],

  /**
   * Test the Brave Search API connection
   */
  async test(data) {
    if (!data.apiKey) {
      return {
        success: false,
        message: "API Key is required",
      };
    }

    try {
      const response = await fetch(
        "https://api.search.brave.com/res/v1/web/search?q=test",
        {
          method: "GET",
          headers: {
            "X-Subscription-Token": data.apiKey,
            Accept: "application/json",
          },
        }
      );

      if (response.ok) {
        return {
          success: true,
          message: "Connected successfully to Brave Search API",
        };
      } else if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          message: "Invalid API key. Please check your credentials.",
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

module.exports = BraveSearchCredentials;
