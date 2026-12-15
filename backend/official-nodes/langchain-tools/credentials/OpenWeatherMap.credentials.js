/**
 * OpenWeatherMap API Credentials
 * Used for weather data
 */
const OpenWeatherMapCredentials = {
  name: "openWeatherMap",
  displayName: "OpenWeatherMap",
  documentationUrl: "https://openweathermap.org/api",
  testable: true,
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      default: "",
      required: true,
      placeholder: "Your OpenWeatherMap API key",
      description: "Your OpenWeatherMap API key",
    },
  ],

  /**
   * Test the OpenWeatherMap API connection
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
        `https://api.openweathermap.org/data/2.5/weather?q=London&appid=${data.apiKey}`,
        {
          method: "GET",
        }
      );

      if (response.ok) {
        return {
          success: true,
          message: "Connected successfully to OpenWeatherMap API",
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

module.exports = OpenWeatherMapCredentials;
