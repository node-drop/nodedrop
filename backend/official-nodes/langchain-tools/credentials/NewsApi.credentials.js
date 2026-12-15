/**
 * News API Credentials
 * Used for news articles
 */
const NewsApiCredentials = {
  name: "newsApi",
  displayName: "News API",
  documentationUrl: "https://newsapi.org/docs",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "Your News API key",
      description: "Your News API key from https://newsapi.org/",
    },
  ],

  /**
   * Test the News API connection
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
        `https://newsapi.org/v2/top-headlines?country=us&pageSize=1&apiKey=${data.apiKey}`,
        {
          method: "GET",
        }
      );

      if (response.ok) {
        const result = await response.json();
        return {
          success: true,
          message: `Connected successfully. ${result.totalResults || 0} articles available.`,
        };
      } else if (response.status === 401) {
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

module.exports = NewsApiCredentials;
