/**
 * Anthropic API Credentials
 *
 * Stores Anthropic API key for authentication
 */

module.exports = {
  name: "anthropicApi",
  displayName: "Anthropic API",
  documentationUrl: "https://docs.anthropic.com/claude/reference/getting-started-with-the-api",
  properties: [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      default: "",
      required: true,
      typeOptions: {
        password: true,
      },
      description: "Your Anthropic API key. Get it from https://console.anthropic.com/",
      placeholder: "sk-ant-api03-...",
    },
  ],
  test: {
    request: {
      baseURL: "https://api.anthropic.com/v1",
      url: "/messages",
      method: "POST",
      headers: {
        "x-api-key": "={{$credentials.apiKey}}",
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: {
        model: "claude-3-haiku-20240307",
        max_tokens: 10,
        messages: [
          {
            role: "user",
            content: "Hi",
          },
        ],
      },
    },
  },
};
