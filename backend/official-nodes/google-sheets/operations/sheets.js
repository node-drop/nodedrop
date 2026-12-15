const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  /**
   * Read data from a sheet
   */
  async readSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const sheetName = this.resolveValue(this.getNodeParameter("sheetName"), item.json);
    const range = this.resolveValue(parameter(this, "range", ""), item.json);
    const hasHeaderRow = parameter(this, "hasHeaderRow", true);
    const valueRenderOption = parameter(this, "options.valueRenderOption", "FORMATTED_VALUE");

    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is required");
    }

    if (!sheetName || sheetName.trim() === "") {
      throw new Error("Sheet Name is required for read operation");
    }

    const fullRange = range ? `${sheetName}!${range}` : sheetName;

    this.logger.info("Reading from Google Sheet", {
      spreadsheetId,
      range: fullRange,
    });

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.values.get({
          spreadsheetId,
          range: fullRange,
          valueRenderOption,
        });
      },
      maxRetries,
      retryDelay, "GET"
    );

    const values = response.data.values || [];

    // Convert to objects if header row exists
    let data = values;
    if (hasHeaderRow && values.length > 0) {
      const headers = values[0];
      data = values.slice(1).map((row) => {
        const obj = {};
        headers.forEach((header, index) => {
          obj[header] = row[index] || null;
        });
        return obj;
      });
    }

    return {
      success: true,
      spreadsheetId,
      sheet: sheetName,
      range: fullRange,
      rowCount: values.length,
      data,
      raw: values,
    };
  },

  /**
   * Create a new sheet
   */
  async createSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const newSheetName = this.resolveValue(this.getNodeParameter("newSheetName"), item.json);
    const sheetIndex = this.getNodeParameter("sheetIndex", 0);

    if (!spreadsheetId || !newSheetName) {
      throw new Error("Spreadsheet ID and New Sheet Name are required");
    }

    this.logger.info("Creating new Google Sheet", {
      spreadsheetId,
      sheetName: newSheetName,
    });

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [
              {
                addSheet: {
                  properties: {
                    title: newSheetName,
                    index: sheetIndex,
                  },
                },
              },
            ],
          },
        });
      },
      maxRetries,
      retryDelay
    );

    const sheetId = response.data.replies[0].addSheet.properties.sheetId;

    return {
      success: true,
      spreadsheetId,
      sheetName: newSheetName,
      sheetId,
      index: sheetIndex,
    };
  },

  /**
   * Delete a sheet
   */
  async deleteSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const sheetId = this.resolveValue(this.getNodeParameter("sheetId"), item.json);

    if (!spreadsheetId || sheetId === "") {
      throw new Error("Spreadsheet ID and Sheet ID are required");
    }

    this.logger.info("Deleting Google Sheet", {
      spreadsheetId,
      sheetId,
    });

    await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [
              {
                deleteSheet: {
                  sheetId: parseInt(sheetId),
                },
              },
            ],
          },
        });
      },
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      spreadsheetId,
      deletedSheetId: sheetId,
    };
  },

  /**
   * Get information about sheets in a spreadsheet
   */
  async getSheetInfo(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);

    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is required");
    }

    this.logger.info("Getting Google Sheet info", {
      spreadsheetId,
    });

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.get({
          spreadsheetId,
          fields: "spreadsheetId,properties,sheets",
        });
      },
      maxRetries,
      retryDelay, "GET"
    );

    const sheets = response.data.sheets.map((sheet) => ({
      sheetId: sheet.properties.sheetId,
      title: sheet.properties.title,
      index: sheet.properties.index,
      sheetType: sheet.properties.sheetType,
      gridProperties: sheet.properties.gridProperties,
    }));

    return {
      success: true,
      spreadsheetId,
      title: response.data.properties.title,
      locale: response.data.properties.locale,
      timeZone: response.data.properties.timeZone,
      sheets,
    };
  },

  /**
   * Create a new spreadsheet file
   */
  async createSpreadsheet(item, sheetsClient, maxRetries, retryDelay) {
    const title = parameter(this, "title", "New Spreadsheet");

    this.logger.info("Creating new Google Spreadsheet", {
      title,
    });

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.create({
          requestBody: {
            properties: {
              title,
            },
          },
        });
      },
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      spreadsheetId: response.data.spreadsheetId,
      properties: response.data.properties,
      spreadsheetUrl: response.data.spreadsheetUrl,
    };
  },
};
