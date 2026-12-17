const axios = require("axios");

module.exports = {

  async makeRequest(url, payload, timeout) {
    try {
      const response = await axios.post(url, payload, {
        headers: { "Content-Type": "application/json" },
        timeout,
      });

      if (!response.data.ok) {
        throw new Error(response.data.description || "Telegram API error");
      }

      return response.data;
    } catch (error) {
      if (error.response?.data) {
        const errData = error.response.data;
        throw new Error(errData.description || `Telegram API error (${errData.error_code})`);
      }
      throw error;
    }
  },
};
