/**
 * SQL Database Credentials
 * Used for SQL database connections
 */
const SqlDatabaseCredentials = {
  name: "sqlDatabase",
  displayName: "SQL Database",
  documentationUrl: "https://typeorm.io/data-source-options",
  testable: false, // Would require actual database connection
  properties: [
    {
      displayName: "Connection String",
      name: "connectionString",
      type: "password",
      default: "",
      required: true,
      placeholder: "postgresql://user:pass@localhost:5432/db",
      description: "Database connection string (PostgreSQL, MySQL, SQLite, etc.)",
    },
  ],

  /**
   * Test the SQL Database connection
   */
  async test(data) {
    if (!data.connectionString) {
      return {
        success: false,
        message: "Connection string is required",
      };
    }

    // Basic validation of connection string format
    const validPrefixes = [
      "postgresql://",
      "postgres://",
      "mysql://",
      "mariadb://",
      "sqlite://",
      "mssql://",
      "oracle://",
    ];

    const hasValidPrefix = validPrefixes.some((prefix) =>
      data.connectionString.startsWith(prefix)
    );

    if (!hasValidPrefix) {
      return {
        success: false,
        message: `Invalid connection string format. Should start with one of: ${validPrefixes.join(", ")}`,
      };
    }

    return {
      success: true,
      message: "Connection string format validated. Actual connection will be tested on first use.",
    };
  },
};

module.exports = SqlDatabaseCredentials;
