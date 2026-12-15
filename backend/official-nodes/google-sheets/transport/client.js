const { retry } = require("@nodedrop/node-sdk");
const { google } = require("googleapis");

module.exports = {

  /**
   * Initialize Google Sheets API client
   */
  async initializeSheetsClient(credentials, accessToken) {
    if (credentials?.authenticationType === "serviceAccount") {
      const serviceAccount = typeof credentials.serviceAccountJson === "string"
        ? JSON.parse(credentials.serviceAccountJson)
        : credentials.serviceAccountJson;

      const auth = new google.auth.JWT({
        email: serviceAccount.client_email,
        key: serviceAccount.private_key,
        scopes: [
          "https://www.googleapis.com/auth/spreadsheets",
          "https://www.googleapis.com/auth/drive",
        ],
      });

      return google.sheets({ version: "v4", auth });
    } else if (accessToken) {
      const auth = {
        getAccessToken: async () => ({ token: accessToken }),
      };
      return google.sheets({ version: "v4", auth });
    } else if (credentials?.apiKey) {
      return google.sheets({ version: "v4", key: credentials.apiKey });
    }

    throw new Error("No valid credentials found");
  },

  /**
   * Retry request with exponential backoff
   */
  async retryRequest(requestFn, maxRetries, retryDelay, method = "POST") {
    return retry(requestFn, { method, maxRetries, retryDelay });
  },

  /**
   * Sleep utility for retry delays
   */
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },
};
