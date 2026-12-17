const SupabaseCredentials = {
  name: "supabase",
  displayName: "Supabase API",
  documentationUrl: "https://supabase.com/docs",
  icon: "⚡",
  color: "#3ECF8E",
  testable: true,
  properties: [
    {
      displayName: "Host",
      name: "host",
      type: "text",
      required: true,
      default: "",
      description: "Supabase project URL (e.g., https://xxxxx.supabase.co)",
      placeholder: "https://xxxxx.supabase.co",
    },
    {
      displayName: "Service Role Secret",
      name: "serviceRole",
      type: "password",
      typeOptions: {
        password: true,
      },
      required: true,
      default: "",
      description: "Supabase service role key (for server-side operations with full access)",
    },
  ],

  /**
   * Test the Supabase connection
   */
  async test(data) {
    // Validate required fields
    if (!data.host || !data.serviceRole) {
      return {
        success: false,
        message: "Host and Service Role Secret are required",
      };
    }

    // Validate URL format
    try {
      new URL(data.host);
    } catch (error) {
      return {
        success: false,
        message: "Invalid host URL format. Expected format: https://xxxxx.supabase.co",
      };
    }

    // Try to connect to Supabase
    try {
      const fetch = require("node-fetch");

      // Test connection with a simple health check
      const response = await fetch(`${data.host}/rest/v1/`, {
        method: "GET",
        headers: {
          "apikey": data.serviceRole,
          "Authorization": `Bearer ${data.serviceRole}`,
        },
      });

      if (response.ok || response.status === 404) {
        // 404 is ok - it means the API is reachable
        return {
          success: true,
          message: `Connected successfully to Supabase at ${data.host}`,
        };
      } else if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          message: "Authentication failed. Invalid service role key.",
        };
      } else {
        return {
          success: false,
          message: `Connection failed with status ${response.status}`,
        };
      }
    } catch (error) {
      if (error.code === "ENOTFOUND") {
        return {
          success: false,
          message: `Cannot resolve host: ${data.host}. Please check the URL.`,
        };
      } else if (error.code === "ETIMEDOUT") {
        return {
          success: false,
          message: `Connection timeout to ${data.host}. Please check network settings.`,
        };
      } else {
        return {
          success: false,
          message: `Connection failed: ${error.message || "Unknown error"}`,
        };
      }
    }
  },
};

module.exports = SupabaseCredentials;
