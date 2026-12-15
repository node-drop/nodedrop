const { retry } = require("@nodedrop/node-sdk");
const axios = require("axios");

module.exports = {

  async makeRequest(method, url, payload, apiKey, timeout, maxRetries, retryDelay) {
    return retry(async () => {
      const response = await axios({ url, method, data: payload ?? undefined, timeout,
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" } });
      return response.data;
    }, { method, maxRetries, retryDelay });
  },

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },
};
