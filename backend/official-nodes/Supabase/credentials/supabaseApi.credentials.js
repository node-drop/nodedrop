const SupabaseApiCredentials = {
  name: "supabaseApi",
  displayName: "Supabase API Key",
  documentationUrl: "https://supabase.com/docs/guides/api",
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
      displayName: "API Key Type",
      name: "apiKeyType",
      type: "options",
      required: true,
      default: "anon",
      options: [
        {
          name: "Anon/Public Key",
          value: "anon",
          description: "Public key for client-side operations (respects RLS policies)",
        },
        {
          name: "Service Role Key",
          value: "service",
          description: "Service role key for server-side operations (bypasses RLS)",
        },
      ],
      description: "Type of API key to use",
    },
    {
      displayName: "API Key",
      name: "apiKey",
      type: "password",
      typeOptions: {
        password: true,
      },
      required: true,
      default: "",
      description: "Supabase API key (anon key or service role key)",
      placeholder: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    },
  ],

  /**
   * Test the Supabase connection
   */
  async test(data) {
    // Validate required fields
    if (!data.host || !data.apiKey) {
      return {
        success: false,
        message: "Host and API Key are required",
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
          "apikey": data.apiKey,
          "Authorization": `Bearer ${data.apiKey}`,
        },
      });

      if (response.ok || response.status === 404) {
        // 404 is ok - it means the API is reachable
        const keyType = data.apiKeyType === "service" ? "Service Role" : "Anon/Public";
        return {
          success: true,
          message: `Connected successfully to Supabase at ${data.host} using ${keyType} key`,
        };
      } else if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          message: "Authentication failed. Invalid API key or insufficient permissions.",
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

module.exports = SupabaseApiCredentials;
