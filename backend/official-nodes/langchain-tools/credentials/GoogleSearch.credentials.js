/**
 * Google Custom Search API Credentials
 * Used for Google Search operations
 */
const GoogleSearchCredentials = {
  name: "googleSearch",
  displayName: "Google Custom Search",
  documentationUrl: "https://developers.google.com/custom-search/v1/introduction",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "Your Google API key",
      description: "Your Google Custom Search API key",
    },
    {
      displayName: "Search Engine ID",
      name: "searchEngineId",
      type: "string",
      default: "",
      required: true,
      placeholder: "Your Search Engine ID (cx)",
      description: "Your Custom Search Engine ID (cx parameter)",
    },
  ],

  /**
   * Test the Google Custom Search API connection
   */
  async test(data) {
    if (!data.apiKey) {
      return {
        success: false,
        message: "API Key is required",
      };
    }

    if (!data.searchEngineId) {
      return {
        success: false,
        message: "Search Engine ID is required",
      };
    }

    try {
      const url = `https://www.googleapis.com/customsearch/v1?key=${data.apiKey}&cx=${data.searchEngineId}&q=test`;

      const response = await fetch(url, {
        method: "GET",
      });

      if (response.ok) {
        const result = await response.json();
        return {
          success: true,
          message: `Connected successfully. Search quota remaining: ${result.queries?.request?.[0]?.count || 'unknown'}`,
        };
      } else if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          message: "Invalid API key or Search Engine ID. Please check your credentials.",
        };
      } else {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: `Connection failed: ${errorData.error?.message || response.statusText}`,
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

module.exports = GoogleSearchCredentials;
