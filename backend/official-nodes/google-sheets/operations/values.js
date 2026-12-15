const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  /**
   * Write data to a sheet (overwrites)
   */
  async writeSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const sheetName = this.resolveValue(this.getNodeParameter("sheetName"), item.json);
    const mappingMode = parameter(this, "mappingMode", "manual");
    const rowDataParam = parameter(this, "rowData", []);
    const jsonDataParam = parameter(this, "jsonData", "{}");
    const columnMappingParam = parameter(this, "columnMapping", {});
    const options = parameter(this, "options", {});
    const valueInputOption = options.valueInputOption || "USER_ENTERED";

    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is required");
    }

    if (!sheetName || sheetName.trim() === "") {
      throw new Error("Sheet Name is required for write operation");
    }

    let data = [];

    if (mappingMode === "manual") {
      // Handle cell-by-cell mapping
      if (!Array.isArray(rowDataParam) || rowDataParam.length === 0) {
        throw new Error("Please add at least one cell mapping");
      }

      for (let i = 0; i < rowDataParam.length; i++) {
        const row = rowDataParam[i];
        if (!row.values || !row.values.cell || row.values.cell.trim() === "") {
          throw new Error(`Row ${i + 1}: Cell is required. Use cell reference (A, B, C, etc) or with row (A1, B5, etc).`);
        }

        const cellInput = row.values.cell.trim().toUpperCase();
        const value = this.resolveValue(row.values.value, item.json);

        // Validate cell reference format (e.g., A1, B5, AA10, etc.)
        if (!/^[A-Z]+(\d+)?$/.test(cellInput)) {
          throw new Error(`Row ${i + 1}: Invalid cell reference "${cellInput}". Use A, B, C, AA, AB (column only) or A1, B5, AA10 (with row).`);
        }

        // If only column letters provided (no row number), default to row 1
        const cellRef = /\d/.test(cellInput) ? `${sheetName}!${cellInput}` : `${sheetName}!${cellInput}1`;

        data.push({
          range: cellRef,
          values: [[value]],
        });
      }

      this.logger.info("Writing cell data to Google Sheet - manual mapping", {
        spreadsheetId,
        sheet: sheetName,
        cellCount: data.length,
        valueInputOption,
      });
    } else if (mappingMode === "automatic") {
      // Handle JSON data input
      // When using expression type, the value is already resolved by the framework
      let jsonData = jsonDataParam;

      // If it's a string (literal JSON), try to parse it
      if (typeof jsonData === "string") {
        try {
          jsonData = JSON.parse(jsonData);
        } catch (e) {
          throw new Error(`Invalid JSON data: ${e.message}`);
        }
      }

      // jsonData should now be an object or array
      if (!jsonData || (typeof jsonData === "object" && Object.keys(jsonData).length === 0)) {
        throw new Error("Please provide JSON data for automatic mapping");
      }

      data = this.convertJsonToSheetData(jsonData, sheetName);
      this.logger.info("Writing JSON data to Google Sheet - automatic mapping", {
        spreadsheetId,
        sheet: sheetName,
        rowCount: data.length,
        valueInputOption,
      });
    } else if (mappingMode === "columnMap") {
      // Handle column mapping
      if (!columnMappingParam || Object.keys(columnMappingParam).length === 0) {
        throw new Error("Please configure column mapping. No columns found in the sheet.");
      }

      // Convert column mapping to cell updates
      let colIndex = 0;
      for (const [columnName, value] of Object.entries(columnMappingParam)) {
        const resolvedValue = this.resolveValue(value, item.json);
        const cellRef = `${sheetName}!${this.indexToColumnLetter(colIndex)}1`;

        data.push({
          range: cellRef,
          values: [[resolvedValue]],
        });

        colIndex++;
      }

      this.logger.info("Writing data to Google Sheet - column mapping", {
        spreadsheetId,
        sheet: sheetName,
        columnCount: Object.keys(columnMappingParam).length,
        valueInputOption,
      });
    } else {
      throw new Error(`Unknown mapping mode: ${mappingMode}`);
    }

    const response = await this.retryRequest(
      async () => {
        const requestBody = {
          data,
          valueInputOption,
        };
        this.logger.info("batchUpdate request body", {
          dataCount: data.length,
          valueInputOption,
        });
        return await sheetsClient.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody,
        });
      },
      maxRetries,
      retryDelay
    );

    this.logger.info("Write response", {
      totalUpdatedCells: response.data.totalUpdatedCells,
      totalUpdatedColumns: response.data.totalUpdatedColumns,
      totalUpdatedRows: response.data.totalUpdatedRows,
      responses: response.data.responses?.length || 0,
    });

    return {
      success: true,
      spreadsheetId,
      sheet: sheetName,
      updatedCells: response.data.totalUpdatedCells,
      updatedRows: response.data.totalUpdatedRows,
      updatedColumns: response.data.totalUpdatedColumns,
      responses: response.data.responses?.length || 0,
    };
  },

  /**
   * Append data to a sheet
   */
  async appendSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const sheetName = this.resolveValue(this.getNodeParameter("sheetName"), item.json);
    const mappingMode = parameter(this, "mappingMode", "manual");
    const rowDataParam = parameter(this, "rowData", []);
    const jsonDataParam = parameter(this, "jsonData", "{}");
    const columnMappingParam = parameter(this, "columnMapping", {});
    const options = parameter(this, "options", {});
    const valueInputOption = options.valueInputOption || "USER_ENTERED";

    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is required");
    }

    if (!sheetName || sheetName.trim() === "") {
      throw new Error("Sheet Name is required for append operation");
    }

    let values = [];

    if (mappingMode === "manual") {
      // Handle cell-by-cell mapping
      if (!Array.isArray(rowDataParam) || rowDataParam.length === 0) {
        throw new Error("Please add at least one cell mapping");
      }

      const columnValueMap = {};
      let maxColumnIndex = -1;

      for (let i = 0; i < rowDataParam.length; i++) {
        const row = rowDataParam[i];
        if (!row.values || !row.values.cell || row.values.cell.trim() === "") {
          throw new Error(`Row ${i + 1}: Cell is required. Use cell reference (A, B, C, etc) or with row (A1, B5, etc).`);
        }

        const cellInput = row.values.cell.trim().toUpperCase();
        const value = this.resolveValue(row.values.value, item.json);

        // Validate cell reference format (e.g., A1, B5, AA10, etc.)
        if (!/^[A-Z]+(\d+)?$/.test(cellInput)) {
          throw new Error(`Row ${i + 1}: Invalid cell reference "${cellInput}". Use A, B, C, AA, AB (column only) or A1, B5, AA10 (with row).`);
        }

        // Extract column letters only (remove row number if present)
        const column = cellInput.replace(/\d+$/, '');

        // Convert column letter to index (A=0, B=1, C=2, etc.)
        let columnIndex = 0;
        for (let j = 0; j < column.length; j++) {
          columnIndex = columnIndex * 26 + (column.charCodeAt(j) - 64);
        }
        columnIndex = columnIndex - 1; // Convert to 0-based

        if (columnIndex < 0) {
          throw new Error(`Row ${i + 1}: Invalid column "${column}". Use A, B, C, etc.`);
        }

        columnValueMap[columnIndex] = value;
        maxColumnIndex = Math.max(maxColumnIndex, columnIndex);
      }

      // Build the row array
      const rowArray = [];
      for (let i = 0; i <= maxColumnIndex; i++) {
        rowArray[i] = columnValueMap[i] !== undefined ? columnValueMap[i] : "";
      }

      values = [rowArray];

      this.logger.info("Appending cell data to Google Sheet - manual mapping", {
        spreadsheetId,
        sheet: sheetName,
        rowCount: values.length,
      });
    } else if (mappingMode === "automatic") {
      // Handle JSON data input
      // When using expression type, the value is already resolved by the framework
      let jsonData = jsonDataParam;

      // If it's a string (literal JSON), try to parse it
      if (typeof jsonData === "string") {
        try {
          jsonData = JSON.parse(jsonData);
        } catch (e) {
          throw new Error(`Invalid JSON data: ${e.message}`);
        }
      }

      // jsonData should now be an object or array
      if (!jsonData || (typeof jsonData === "object" && Object.keys(jsonData).length === 0)) {
        throw new Error("Please provide JSON data for automatic mapping");
      }

      values = this.convertJsonToRows(jsonData);
      this.logger.info("Appending JSON data to Google Sheet - automatic mapping", {
        spreadsheetId,
        sheet: sheetName,
        rowCount: values.length,
        valueInputOption,
      });
    } else if (mappingMode === "columnMap") {
      // Handle column mapping
      if (!columnMappingParam || Object.keys(columnMappingParam).length === 0) {
        throw new Error("Please configure column mapping. No columns found in the sheet.");
      }

      // Convert column mapping to row values
      const rowValues = [];
      for (const [columnName, value] of Object.entries(columnMappingParam)) {
        const resolvedValue = this.resolveValue(value, item.json);
        rowValues.push(resolvedValue);
      }

      values = [rowValues];

      this.logger.info("Appending data to Google Sheet - column mapping", {
        spreadsheetId,
        sheet: sheetName,
        columnCount: Object.keys(columnMappingParam).length,
        valueInputOption,
      });
    } else {
      throw new Error(`Unknown mapping mode: ${mappingMode}`);
    }

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.values.append({
          spreadsheetId,
          range: sheetName,
          valueInputOption,
          requestBody: { values },
        });
      },
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      spreadsheetId,
      sheet: sheetName,
      appendedRows: response.data.updates.updatedRows,
      appendedCells: response.data.updates.updatedCells,
      tableRange: response.data.tableRange,
    };
  },

  /**
   * Update specific cells
   */
  async updateSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const sheetName = this.resolveValue(this.getNodeParameter("sheetName"), item.json);
    const updateDataParam = this.getNodeParameter("updateData");
    const valueInputOption = parameter(this, "options.valueInputOption", "USER_ENTERED");

    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is required");
    }

    if (!sheetName || sheetName.trim() === "") {
      throw new Error("Sheet Name is required for update operation");
    }

    const updateData = typeof updateDataParam === "string" ? JSON.parse(updateDataParam) : updateDataParam;

    // Build requests for each cell update
    const requests = Object.entries(updateData).map(([cell, value]) => ({
      range: `${sheetName}!${cell}`,
      values: [[value]],
    }));

    this.logger.info("Updating Google Sheet cells", {
      spreadsheetId,
      sheet: sheetName,
      cellCount: requests.length,
    });

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: { data: requests, valueInputOption },
        });
      },
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      spreadsheetId,
      sheet: sheetName,
      updatedCells: requests.length,
      responses: response.data.responses,
    };
  },

  /**
   * Clear a range of cells
   */
  async clearSheet(item, sheetsClient, maxRetries, retryDelay) {
    const spreadsheetId = this.resolveValue(this.getNodeParameter("spreadsheetId"), item.json);
    const sheetName = this.resolveValue(this.getNodeParameter("sheetName"), item.json);
    const range = this.resolveValue(parameter(this, "range", ""), item.json);

    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is required");
    }

    if (!sheetName || sheetName.trim() === "") {
      throw new Error("Sheet Name is required for clear operation");
    }

    const fullRange = range ? `${sheetName}!${range}` : sheetName;

    this.logger.info("Clearing Google Sheet range", {
      spreadsheetId,
      range: fullRange,
    });

    const response = await this.retryRequest(
      async () => {
        return await sheetsClient.spreadsheets.values.clear({
          spreadsheetId,
          range: fullRange,
        });
      },
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      spreadsheetId,
      sheet: sheetName,
      clearedRange: response.data.clearedRange,
    };
  },
};
