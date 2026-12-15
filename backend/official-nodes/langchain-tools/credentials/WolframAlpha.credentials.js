/**
 * Wolfram Alpha API Credentials
 * Used for computational knowledge queries
 */
const WolframAlphaCredentials = {
  name: "wolframAlpha",
  displayName: "Wolfram Alpha",
  documentationUrl: "https://products.wolframalpha.com/api/",
  testable: true,
  properties: [
    {
      displayName: "App ID",
      name: "appId",
      type: "password",
      default: "",
      required: true,
      placeholder: "Your Wolfram Alpha App ID",
      description: "Your Wolfram Alpha App ID",
    },
  ],

  /**
   * Test the Wolfram Alpha API connection
   */
  async test(data) {
    if (!data.appId) {
      return {
        success: false,
        message: "App ID is required",
      };
    }

    try {
      const url = `https://api.wolframalpha.com/v2/query?appid=${data.appId}&input=2%2B2&format=plaintext&output=json`;

      const response = await fetch(url, {
        method: "GET",
      });

      if (response.ok) {
        return {
          success: true,
          message: "Connected successfully to Wolfram Alpha API",
        };
      } else if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          message: "Invalid App ID. Please check your credentials.",
        };
      } else {
        return {
          success: false,
          message: `Connection failed: ${response.statusText}`,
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

module.exports = WolframAlphaCredentials;
