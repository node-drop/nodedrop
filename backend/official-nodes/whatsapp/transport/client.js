const { retry } = require("@nodedrop/node-sdk");
const axios = require("axios");

module.exports = {

  /**
   * Make a WhatsApp API request with retry logic
   */
  async makeWhatsAppRequest(url, payload, accessToken, timeout, maxRetries, retryDelay) {
    try {
      return await retry(async () => {
        const response = await axios.post(url, payload, {
          headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" }, timeout
        });
        return response.data;
      }, { method: "POST", maxRetries, retryDelay });
    } catch (error) {
      const details = error.response?.data?.error;
      throw details ? this.handleWhatsAppError(details) : error;
    }
  },

  /**
   * Handle WhatsApp API errors with helpful messages
   */
  handleWhatsAppError(errorData) {
    const errorMessages = {
      100: "Invalid parameter. Check your request parameters.",
      190: "Invalid or expired access token. Please generate a new token.",
      200: "Permission denied. Check your app permissions.",
      368: "Temporarily blocked for policy violations.",
      131000: "Something went wrong. Please try again.",
      131005: "Access denied. Check your permissions.",
      131008: "Required parameter is missing.",
      131009: "Invalid parameter value.",
      131016: "Service temporarily unavailable. Please try again.",
      131021: "Recipient phone number not on WhatsApp.",
      131026: "Message undeliverable. The recipient may have blocked you.",
      131031: "Business account is locked.",
      131042: "Business eligibility payment issue.",
      131045: "Incorrect certificate. Check your business verification.",
      131047: "Re-engagement message required. Use a template message.",
      131048: "Spam rate limit hit. Slow down your messages.",
      131051: "Invalid user. The phone number is not valid.",
      131052: "Media download failed. Check the media URL.",
      131053: "Media upload failed. Try again.",
      132000: "Template parameter count mismatch.",
      132001: "Template does not exist.",
      132005: "Template hydration failed. Check your parameters.",
      132007: "Template format character policy violated.",
      132012: "Template parameter format mismatch.",
      132015: "Template is paused.",
      132016: "Template is disabled.",
      133000: "Incomplete deregistration. Contact support.",
      133004: "Server temporarily unavailable. Please try again.",
      133005: "Two-step verification PIN is incorrect.",
      133006: "Phone number needs to be verified.",
      133008: "Too many PIN guesses. Try again later.",
      133009: "PIN guessed too fast. Slow down.",
      133010: "Phone number not registered.",
      135000: "Generic error. Please try again.",
      80007: "Rate limit exceeded. Please slow down your requests.",
    };

    const code = errorData.code;
    const message = errorMessages[code] || errorData.message || `WhatsApp API error (code: ${code})`;

    const error = new Error(message);
    error.whatsappError = errorData;
    error.code = code;
    return error;
  },

  /**
   * Sleep utility for retry delays
   */
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },
};
