const { retry } = require("@nodedrop/node-sdk");
const axios = require("axios");

module.exports = {

  async makeGitHubRequest(url, payload, credentials, method = "POST", timeout, maxRetries, retryDelay) {
    return retry(async () => {
      const response = await axios({
        url, data: method === "GET" ? undefined : payload, method, timeout,
        headers: { Authorization: "token " + credentials.accessToken, Accept: "application/vnd.github.v3+json" },
      });
      return response.data;
    }, { method, maxRetries, retryDelay });
  },

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },
};
