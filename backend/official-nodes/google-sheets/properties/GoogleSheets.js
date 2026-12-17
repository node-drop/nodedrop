module.exports = {

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Google Sheets credentials (uses global Google OAuth2)",
      placeholder: "Select credentials...",
      allowedTypes: ["googleOAuth2"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "autocomplete",
      required: true,
      default: "read",
      typeOptions: {
        loadOptionsMethod: "getOperations",
      },
      tooltip: "Select the operation to perform on the spreadsheet",
    },

    {
      displayName: "Title",
      name: "title",
      type: "string",
      required: true,
      default: "New Spreadsheet",
      placeholder: "My Spreadsheet",
      description: "Title of the new spreadsheet",
      displayOptions: {
        show: {
          operation: ["create"],
        },
      },
    },

    // Common fields
    {
      displayName: "Spreadsheet ID",
      name: "spreadsheetId",
      type: "autocomplete",
      required: true,
      default: "",
      typeOptions: {
        loadOptionsMethod: "getSpreadsheets",
        loadOptionsDependsOn: ["authentication"],
      },
      description: "Select a Google Sheet or enter the spreadsheet ID",
      displayOptions: {
        show: {
          operation: ["read", "write", "append", "update", "clear", "createSheet", "deleteSheet", "getSheetInfo"],
        },
      },
    },

    // Read operation fields
    {
      displayName: "Sheet Name",
      name: "sheetName",
      type: "autocomplete",
      required: false,
      default: "",
      typeOptions: {
        loadOptionsMethod: "getSheets",
        loadOptionsDependsOn: ["spreadsheetId", "authentication"],
      },
      placeholder: "Select a sheet",
      tooltip: "Name of the sheet to perform the operation on",
      displayOptions: {
        show: {
          operation: ["read", "write", "append", "update", "clear"],
        },
      },
    },
    {
      displayName: "Range",
      name: "range",
      type: "expression",
      default: "",
      placeholder: "A1:D10 or {{json.range}}",
      description: "Range to read (e.g., A1:D10). Leave empty to read entire sheet",
      displayOptions: {
        show: {
          operation: ["read", "clear"],
        },
      },
    },
    {
      displayName: "Has Header Row",
      name: "hasHeaderRow",
      type: "boolean",
      default: true,
      description: "First row contains headers",
      displayOptions: {
        show: {
          operation: ["read"],
        },
      },
    },

    // Write/Append operation fields - Mapping mode selector
    {
      displayName: "Mapping Mode",
      name: "mappingMode",
      type: "options",
      default: "manual",
      description: "Choose how to map data to cells",
      displayOptions: {
        show: {
          operation: ["write", "append"],
        },
      },
      options: [
        {
          name: "Map Each Cell Manually",
          value: "manual",
          description: "Specify each cell individually",
        },
        {
          name: "Map Automatically",
          value: "automatic",
          description: "Auto-map JSON data to columns",
        },
        {
          name: "Column Mapping",
          value: "columnMap",
          description: "Map columns like in database operations",
        },
      ],
    },

    // Write/Append operation fields - Cell mapping
    {
      displayName: "Row Data",
      name: "rowData",
      type: "collection",
      required: true,
      default: [],
      description: "Map cells to values for your row",
      displayOptions: {
        show: {
          operation: ["write", "append"],
          mappingMode: ["manual"],
        },
      },
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Cell",
      },
      component: "RepeatingField",
      componentProps: {
        compact: false,
        fields: [
          {
            displayName: "Cell",
            name: "cell",
            type: "string",
            required: true,
            default: "",
            placeholder: "A, B, C, A1, B5, etc.",
            description: "Cell reference (A, B, C, AA, AB...) or with row (A1, B5, AA10...)",
          },
          {
            displayName: "Value",
            name: "value",
            type: "expression",
            required: true,
            default: "",
            placeholder: "Enter value or {{json.field}}",
            description: "Value or expression",
          },
        ],
      },
    },

    // JSON data input for direct insertion
    {
      displayName: "JSON Data",
      name: "jsonData",
      type: "expression",
      required: false,
      default: "{}",
      placeholder: '{"name": "John", "email": "john@example.com"} or {{json.data}}',
      description: "JSON object (converted to row) or 2D array of rows to insert directly. Supports expressions like {{json.data}}",
      displayOptions: {
        show: {
          operation: ["write", "append"],
          mappingMode: ["automatic"],
        },
      },
    },

    // Column mapping for structured data
    {
      displayName: "Column Mapping",
      name: "columnMapping",
      type: "columnsMap",
      required: false,
      default: {},
      description: "Map sheet columns to values using expressions. Each column will have an input field.",
      displayOptions: {
        show: {
          operation: ["write", "append"],
          mappingMode: ["columnMap"],
        },
      },
      typeOptions: {
        loadOptionsMethod: "getSheetColumns",
        loadOptionsDependsOn: ["spreadsheetId", "sheetName"],
      },
    },

    // Update operation fields
    {
      displayName: "Update Data",
      name: "updateData",
      type: "json",
      required: true,
      default: "{}",
      placeholder: '{"A1": "value", "B2": 123, "C3": true}',
      description: "Cell updates as object with cell references as keys",
      displayOptions: {
        show: {
          operation: ["update"],
        },
      },
    },

    // Create Sheet fields
    {
      displayName: "New Sheet Name",
      name: "newSheetName",
      type: "expression",
      required: true,
      default: "",
      placeholder: "New Sheet or {{json.sheetName}}",
      description: "Name for the new sheet",
      displayOptions: {
        show: {
          operation: ["createSheet"],
        },
      },
    },
    {
      displayName: "Sheet Index",
      name: "sheetIndex",
      type: "number",
      default: 0,
      description: "Position to insert the new sheet (0 = first)",
      displayOptions: {
        show: {
          operation: ["createSheet"],
        },
      },
    },

    // Delete Sheet fields
    {
      displayName: "Sheet ID",
      name: "sheetId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "0 or {{json.sheetId}}",
      description: "Sheet ID to delete (get from getSheetInfo operation)",
      displayOptions: {
        show: {
          operation: ["deleteSheet"],
        },
      },
    },

    // Options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional configuration options",
      options: [
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
        {
          displayName: "Max Retries",
          name: "maxRetries",
          type: "number",
          default: 3,
          description: "Number of retry attempts",
        },
        {
          displayName: "Retry Delay (ms)",
          name: "retryDelay",
          type: "number",
          default: 1000,
          description: "Initial delay between retries (exponential backoff)",
        },
        {
          displayName: "Value Render Option",
          name: "valueRenderOption",
          type: "options",
          default: "FORMATTED_VALUE",
          description: "How to render values in responses",
          options: [
            {
              name: "Formatted Value",
              value: "FORMATTED_VALUE",
              description: "Values formatted according to cell format",
            },
            {
              name: "Unformatted Value",
              value: "UNFORMATTED_VALUE",
              description: "Raw values without formatting",
            },

            {
              name: "Formula",
              value: "FORMULA",
              description: "Formulas instead of calculated values",
            },
          ],
        },
        {
          displayName: "Value Input Option",
          name: "valueInputOption",
          type: "options",
          default: "USER_ENTERED",
          description: "How to interpret input data",
          options: [
            {
              name: "User Entered",
              value: "USER_ENTERED",
              description: "Parse values as if entered by user (numbers remain numbers, strings convert if possible)",
            },
            {
              name: "Raw",
              value: "RAW",
              description: "Store values as-is without parsing",
            },
          ],
        },
      ],
    },
  ],
};
