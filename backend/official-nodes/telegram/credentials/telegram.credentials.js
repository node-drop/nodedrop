/**
 * Telegram Bot API Credentials
 *
 * Requires a Telegram Bot token from @BotFather
 * Create a bot: https://core.telegram.org/bots#creating-a-new-bot
 */

const axios = require("axios");

const TelegramCredentials = {
  name: "telegram",
  displayName: "Telegram Bot API",
  type: "credential",
  documentationUrl: "https://core.telegram.org/bots/api",
  testable: true,
  properties: [
    {
      displayName: "Bot Token",
      name: "botToken",
      type: "password",
      default: "",
      required: true,
      placeholder: "123456789:ABCdefGHIjklMNOpqrsTUVwxyz",
      description: "Bot token from @BotFather",
    },
  ],

  /**
   * Test the Telegram Bot API connection
   */
  async test(data) {
    if (!data.botToken) {
      return {
        success: false,
        message: "Bot token is required",
      };
    }

    try {
      const response = await axios.get(
        `https://api.telegram.org/bot${data.botToken}/getMe`,
        { timeout: 10000 }
      );

      if (response.data.ok) {
        const bot = response.data.result;
        return {
          success: true,
          message: `Connected successfully as @${bot.username} (${bot.first_name})`,
        };
      }

      return {
        success: false,
        message: response.data.description || "Unknown error",
      };
    } catch (error) {
      const errorData = error.response?.data;

      if (errorData && !errorData.ok) {
        if (errorData.error_code === 401) {
          return {
            success: false,
            message: "Invalid bot token. Please check your token from @BotFather.",
          };
        }
        return {
          success: false,
          message: `API Error: ${errorData.description || "Unknown error"}`,
        };
      }

      return {
        success: false,
        message: `Connection failed: ${error.message || "Unknown error"}`,
      };
    }
  },
};

module.exports = TelegramCredentials;
