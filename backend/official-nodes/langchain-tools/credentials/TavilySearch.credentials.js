/**
 * Tavily Search API Credentials
 * Used for Tavily AI-optimized search
 */
const TavilySearchCredentials = {
  name: "tavilySearch",
  displayName: "Tavily Search",
  documentationUrl: "https://tavily.com/",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "tvly-...",
      description: "Your Tavily API key",
    },
  ],

  /**
   * Test the Tavily Search API connection
   */
  async test(data) {
    if (!data.apiKey) {
      return {
        success: false,
        message: "API Key is required",
      };
    }

    if (!data.apiKey.startsWith("tvly-")) {
      return {
        success: false,
        message: "Invalid API key format. Tavily keys should start with 'tvly-'",
      };
    }

    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          api_key: data.apiKey,
          query: "test",
          max_results: 1,
        }),
      });

      if (response.ok) {
        return {
          success: true,
          message: "Connected successfully to Tavily Search API",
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
          message: `Connection failed: ${errorData.error || response.statusText}`,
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

module.exports = TavilySearchCredentials;
