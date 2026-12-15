/**
 * Google Sheets Credentials
 * Used for Google Sheets operations
 */
const GoogleSheetsCredentials = {
  name: "googleSheets",
  displayName: "Google Sheets",
  documentationUrl: "https://developers.google.com/sheets/api/guides/authorizing",
  testable: false, // Complex to test without making actual API calls
  properties: [
    {
      displayName: "Service Account JSON",
      name: "serviceAccountJson",
      type: "password",
      default: "",
      required: true,
      placeholder: '{"type": "service_account", ...}',
      description: "Your Google Service Account credentials JSON",
      typeOptions: {
        rows: 10,
      },
    },
  ],

  /**
   * Test the Google Sheets connection
   */
  async test(data) {
    if (!data.serviceAccountJson) {
      return {
        success: false,
        message: "Service Account JSON is required",
      };
    }

    try {
      const credentials = JSON.parse(data.serviceAccountJson);

      if (!credentials.type || credentials.type !== "service_account") {
        return {
          success: false,
          message: "Invalid credentials format. Must be a service account JSON.",
        };
      }

      if (!credentials.client_email || !credentials.private_key) {
        return {
          success: false,
          message: "Invalid credentials. Missing client_email or private_key.",
        };
      }

      return {
        success: true,
        message: `Credentials validated for ${credentials.client_email}`,
      };
    } catch (error) {
      return {
        success: false,
        message: `Invalid JSON: ${error.message}`,
      };
    }
  },
};

module.exports = GoogleSheetsCredentials;
