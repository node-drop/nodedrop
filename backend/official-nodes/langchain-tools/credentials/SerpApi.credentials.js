/**
 * SerpAPI Credentials
 * Used for Google search via SerpAPI
 */
const SerpApiCredentials = {
  name: "serpApi",
  displayName: "SerpAPI",
  documentationUrl: "https://serpapi.com/manage-api-key",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "Your SerpAPI key",
      description: "Your SerpAPI key from https://serpapi.com/manage-api-key",
    },
  ],

  /**
   * Test the SerpAPI connection
   */
  async test(data) {
    if (!data.apiKey) {
      return {
        success: false,
        message: "API key is required",
      };
    }

    try {
      const response = await fetch(
        `https://serpapi.com/account.json?api_key=${data.apiKey}`,
        {
          method: "GET",
        }
      );

      if (response.ok) {
        const account = await response.json();
        return {
          success: true,
          message: `Connected successfully. Searches this month: ${account.total_searches_this_month || 0}`,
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

module.exports = SerpApiCredentials;
