const { google } = require("googleapis");

module.exports = {

  /**
   * Load options for dynamic fields
   */
  loadOptions: {
    /**
     * Get list of available operations
     */
    async getOperations() {
      return [
        {
          name: "Read",
          value: "read",
          description: "Read data from a sheet",
        },
        {
          name: "Write",
          value: "write",
          description: "Write data to a sheet (overwrites existing)",
        },
        {
          name: "Append",
          value: "append",
          description: "Append data to the end of a sheet",
        },
        {
          name: "Update",
          value: "update",
          description: "Update specific cells",
        },
        {
          name: "Clear",
          value: "clear",
          description: "Clear a range of cells",
        },
        {
          name: "Create Sheet",
          value: "createSheet",
          description: "Create a new sheet",
        },
        {
          name: "Delete Sheet",
          value: "deleteSheet",
          description: "Delete a sheet",
        },
        {
          name: "Get Sheet Info",
          value: "getSheetInfo",
          description: "Get information about sheets in a spreadsheet",
        },
        {
          name: "Create Spreadsheet",
          value: "create",
          description: "Create a new spreadsheet file",
        },
      ];
    },

    /**
     * Get list of spreadsheets for autocomplete
     * Uses Sheets API instead of Drive API to avoid permission issues
     */
    async getSpreadsheets() {
      try {
        // Get credentials
        let credentials = null;
        let credentialType = null;

        // Try OAuth2 core credential
        try {
          credentials = await this.getCredentials("googleOAuth2");
          if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
            credentialType = "oauth2";
          }
        } catch (error) {
          // OAuth2 credential not available
        }

        if (!credentials || !credentialType) {
          return [
            {
              name: "No credentials configured",
              value: "",
              description: "Please configure Google Sheets credentials first",
            },
          ];
        }

        // Create auth using global googleOAuth2 credentials
        let auth;
        if (credentialType === "oauth2") {
          auth = new google.auth.OAuth2(
            credentials.clientId,
            credentials.clientSecret
          );
          auth.setCredentials({
            access_token: credentials.accessToken,
            refresh_token: credentials.refreshToken,
          });
        } else {
          return [];
        }

        // Try using Drive API first (if user has Drive scope)
        try {
          const driveClient = google.drive({ version: "v3", auth });

          const response = await driveClient.files.list({
            q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
            spaces: "drive",
            fields: "files(id,name,modifiedTime)",
            pageSize: 100,
            orderBy: "modifiedTime desc",
          });

          const spreadsheets = (response.data.files || []).map((file) => ({
            name: file.name,
            value: file.id,
            description: `Modified: ${new Date(file.modifiedTime).toLocaleDateString()}`,
          }));

          return spreadsheets;
        } catch (driveError) {
          // If Drive API fails due to permissions, return empty list with helpful message
          if (driveError.message && driveError.message.includes("Insufficient Permission")) {
            return [
              {
                name: "Permission required",
                value: "",
                description: "Add Google Drive scope to your credentials to list spreadsheets",
              },
            ];
          }
          throw driveError;
        }
      } catch (error) {
        console.error("Error getting spreadsheets:", error);
        return [
          {
            name: "Error loading spreadsheets",
            value: "",
            description: "Please enter the spreadsheet ID manually",
          },
        ];
      }
    },

    /**
     * Get list of sheets in a spreadsheet
     */
    async getSheets() {
      try {
        const spreadsheetId = this.getNodeParameter("spreadsheetId");

        if (!spreadsheetId) {
          return [
            {
              name: "Select a spreadsheet first",
              value: "",
              description: "Choose a spreadsheet to see available sheets",
            },
          ];
        }

        // Get credentials
        let credentials = null;
        let credentialType = null;

        try {
          credentials = await this.getCredentials("googleOAuth2");
          if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
            credentialType = "oauth2";
          }
        } catch (error) {
          // OAuth2 credential not available
        }

        if (!credentials || !credentialType) {
          return [
            {
              name: "No credentials configured",
              value: "",
              description: "Please configure Google Sheets credentials first",
            },
          ];
        }

        // Create auth
        let auth;
        if (credentialType === "oauth2") {
          auth = new google.auth.OAuth2(
            credentials.clientId,
            credentials.clientSecret
          );
          auth.setCredentials({
            access_token: credentials.accessToken,
            refresh_token: credentials.refreshToken,
          });
        } else {
          return [];
        }

        // Get sheets from spreadsheet
        const sheetsClient = google.sheets({ version: "v4", auth });

        const response = await sheetsClient.spreadsheets.get({
          spreadsheetId,
          fields: "sheets(properties(title,sheetId))",
        });

        const sheets = (response.data.sheets || []).map((sheet) => ({
          name: sheet.properties.title,
          value: sheet.properties.title,
          description: `Sheet ID: ${sheet.properties.sheetId}`,
        }));

        return sheets.length > 0 ? sheets : [
          {
            name: "No sheets found",
            value: "",
            description: "This spreadsheet has no sheets",
          },
        ];
      } catch (error) {
        console.error("Error getting sheets:", error);
        return [
          {
            name: "Error loading sheets",
            value: "",
            description: "Please enter the sheet name manually",
          },
        ];
      }
    },

    /**
     * Get list of columns from a sheet for column mapping
     */
    async getSheetColumns() {
      try {
        const spreadsheetId = this.getNodeParameter("spreadsheetId");
        const sheetName = this.getNodeParameter("sheetName");

        if (!spreadsheetId || !sheetName) {
          return [];
        }

        // Get credentials
        let credentials = null;
        let credentialType = null;

        try {
          credentials = await this.getCredentials("googleOAuth2");
          if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
            credentialType = "oauth2";
          }
        } catch (error) {
          // OAuth2 credential not available
        }

        if (!credentials || !credentialType) {
          return [];
        }

        // Create auth
        let auth;
        if (credentialType === "oauth2") {
          auth = new google.auth.OAuth2(
            credentials.clientId,
            credentials.clientSecret
          );
          auth.setCredentials({
            access_token: credentials.accessToken,
            refresh_token: credentials.refreshToken,
          });
        } else {
          return [];
        }

        // Get first row (headers) from sheet
        const sheetsClient = google.sheets({ version: "v4", auth });

        const response = await sheetsClient.spreadsheets.values.get({
          spreadsheetId,
          range: `${sheetName}!1:1`,
        });

        const headers = response.data.values?.[0] || [];

        if (headers.length === 0) {
          return [
            {
              name: "No columns found",
              value: "",
              displayName: "No columns",
              description: "No headers found in the first row of the sheet",
              type: "expression",
            },
          ];
        }

        // Convert headers to columnsMap format
        return headers
          .filter((header) => header && header.trim())
          .map((header) => ({
            name: header,
            value: header,
            displayName: header,
            description: `Column: ${header}`,
            type: "expression",
            placeholder: `Enter value for ${header}...`,
          }));
      } catch (error) {
        console.error("Error getting sheet columns:", error);
        return [
          {
            name: "Error loading columns",
            value: "",
            displayName: "Error",
            description: `Failed to load columns: ${error.message}`,
            type: "expression",
          },
        ];
      }
    },
  },
};
