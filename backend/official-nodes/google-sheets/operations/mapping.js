module.exports = {

  /**
   * Normalize data to 2D array format
   */
  normalizeData(data) {
    if (!Array.isArray(data)) {
      throw new Error("Data must be an array");
    }

    if (data.length === 0) {
      return [];
    }

    // If first element is an array, assume it's already 2D
    if (Array.isArray(data[0])) {
      return data;
    }

    // If first element is an object, convert to 2D array
    if (typeof data[0] === "object" && data[0] !== null) {
      const headers = Object.keys(data[0]);
      const rows = [headers];

      for (const obj of data) {
        const row = headers.map((header) => obj[header] ?? "");
        rows.push(row);
      }

      return rows;
    }

    // Single row of values
    return [data];
  },

  /**
   * Convert JSON data to sheet data format for batchUpdate
   * Handles both objects (single row) and arrays (multiple rows)
   */
  convertJsonToSheetData(jsonData, sheetName) {
    const data = [];

    if (Array.isArray(jsonData)) {
      // If it's already a 2D array, convert each row to cell updates
      if (jsonData.length > 0 && Array.isArray(jsonData[0])) {
        for (let rowIdx = 0; rowIdx < jsonData.length; rowIdx++) {
          const row = jsonData[rowIdx];
          for (let colIdx = 0; colIdx < row.length; colIdx++) {
            const cellRef = `${sheetName}!${this.indexToColumnLetter(colIdx)}${rowIdx + 1}`;
            data.push({
              range: cellRef,
              values: [[row[colIdx]]],
            });
          }
        }
      } else {
        // Array of objects - convert to rows
        const rows = this.convertJsonToRows(jsonData);
        for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
          const row = rows[rowIdx];
          for (let colIdx = 0; colIdx < row.length; colIdx++) {
            const cellRef = `${sheetName}!${this.indexToColumnLetter(colIdx)}${rowIdx + 1}`;
            data.push({
              range: cellRef,
              values: [[row[colIdx]]],
            });
          }
        }
      }
    } else if (typeof jsonData === "object" && jsonData !== null) {
      // Single object - convert to single row
      const values = Object.values(jsonData);
      for (let colIdx = 0; colIdx < values.length; colIdx++) {
        const cellRef = `${sheetName}!${this.indexToColumnLetter(colIdx)}1`;
        data.push({
          range: cellRef,
          values: [[values[colIdx]]],
        });
      }
    }

    return data;
  },

  /**
   * Convert JSON data to 2D array rows
   * Handles both objects (single row) and arrays (multiple rows)
   */
  convertJsonToRows(jsonData) {
    if (Array.isArray(jsonData)) {
      // If it's already a 2D array, return as-is
      if (jsonData.length > 0 && Array.isArray(jsonData[0])) {
        return jsonData;
      }

      // Array of objects - convert to rows
      if (jsonData.length > 0 && typeof jsonData[0] === "object" && jsonData[0] !== null) {
        const headers = Object.keys(jsonData[0]);
        const rows = [headers];

        for (const obj of jsonData) {
          const row = headers.map((header) => obj[header] ?? "");
          rows.push(row);
        }

        return rows;
      }

      // Array of primitives - return as single row
      return [jsonData];
    } else if (typeof jsonData === "object" && jsonData !== null) {
      // Single object - convert to single row with values
      const values = Object.values(jsonData);
      return [values];
    }

    return [];
  },

  /**
   * Convert column index to letter (0=A, 1=B, 26=AA, etc.)
   */
  indexToColumnLetter(index) {
    let letter = '';
    let num = index + 1;

    while (num > 0) {
      num--;
      letter = String.fromCharCode(65 + (num % 26)) + letter;
      num = Math.floor(num / 26);
    }

    return letter;
  },
};
