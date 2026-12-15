const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  async sendMedia(item, method, mediaField, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const mediaSource = parameter(this, "mediaSource", "url");
    const caption = this.resolveValue(parameter(this, "caption", ""), item.json);
    const parseMode = parameter(this, "parseMode", "None");
    const inlineKeyboard = parameter(this, "inlineKeyboard", "");
    const options = parameter(this, "options", {});

    if (!chatId) {
      throw new Error("Chat ID is required");
    }

    let mediaValue;
    if (mediaSource === "url") {
      mediaValue = this.resolveValue(this.getNodeParameter("mediaUrl"), item.json);
    } else {
      mediaValue = this.resolveValue(this.getNodeParameter("fileId"), item.json);
    }

    if (!mediaValue) {
      throw new Error("Media URL or File ID is required");
    }

    const payload = {
      chat_id: chatId,
      [mediaField]: mediaValue,
    };

    if (caption) payload.caption = caption;
    if (parseMode !== "None") payload.parse_mode = parseMode;
    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;
    if (options.replyToMessageId) payload.reply_to_message_id = options.replyToMessageId;

    if (inlineKeyboard) {
      const keyboard = typeof inlineKeyboard === "string" ? JSON.parse(inlineKeyboard) : inlineKeyboard;
      payload.reply_markup = { inline_keyboard: keyboard };
    }

    const response = await this.makeRequest(`${baseUrl}/${method}`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
      fileId: response.result[mediaField]?.file_id || response.result.document?.file_id,
    };
  },

  async sendLocation(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const latitude = this.resolveValue(this.getNodeParameter("latitude"), item.json);
    const longitude = this.resolveValue(this.getNodeParameter("longitude"), item.json);
    const options = parameter(this, "options", {});

    if (!chatId || !latitude || !longitude) {
      throw new Error("Chat ID, latitude, and longitude are required");
    }

    const payload = {
      chat_id: chatId,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
    };

    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;
    if (options.replyToMessageId) payload.reply_to_message_id = options.replyToMessageId;

    const response = await this.makeRequest(`${baseUrl}/sendLocation`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
    };
  },

  async sendVenue(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const latitude = this.resolveValue(this.getNodeParameter("latitude"), item.json);
    const longitude = this.resolveValue(this.getNodeParameter("longitude"), item.json);
    const title = this.resolveValue(this.getNodeParameter("venueTitle"), item.json);
    const address = this.resolveValue(this.getNodeParameter("venueAddress"), item.json);
    const options = parameter(this, "options", {});

    if (!chatId || !latitude || !longitude || !title || !address) {
      throw new Error("Chat ID, latitude, longitude, title, and address are required");
    }

    const payload = {
      chat_id: chatId,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      title: title,
      address: address,
    };

    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;

    const response = await this.makeRequest(`${baseUrl}/sendVenue`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
    };
  },

  async sendContact(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const phoneNumber = this.resolveValue(this.getNodeParameter("phoneNumber"), item.json);
    const firstName = this.resolveValue(this.getNodeParameter("firstName"), item.json);
    const lastName = this.resolveValue(parameter(this, "lastName", ""), item.json);
    const options = parameter(this, "options", {});

    if (!chatId || !phoneNumber || !firstName) {
      throw new Error("Chat ID, phone number, and first name are required");
    }

    const payload = {
      chat_id: chatId,
      phone_number: phoneNumber,
      first_name: firstName,
    };

    if (lastName) payload.last_name = lastName;
    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;

    const response = await this.makeRequest(`${baseUrl}/sendContact`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
    };
  },

  async sendPoll(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const question = this.resolveValue(this.getNodeParameter("pollQuestion"), item.json);
    const optionsParam = this.getNodeParameter("pollOptions");
    const pollType = parameter(this, "pollType", "regular");
    const isAnonymous = parameter(this, "isAnonymous", true);
    const options = parameter(this, "options", {});

    if (!chatId || !question) {
      throw new Error("Chat ID and poll question are required");
    }

    const pollOptions = typeof optionsParam === "string" ? JSON.parse(optionsParam) : optionsParam;

    if (!pollOptions || pollOptions.length < 2 || pollOptions.length > 10) {
      throw new Error("Poll requires 2-10 options");
    }

    const payload = {
      chat_id: chatId,
      question: question,
      options: pollOptions,
      is_anonymous: isAnonymous,
      type: pollType,
    };

    if (pollType === "quiz") {
      payload.correct_option_id = this.getNodeParameter("correctOption", 0);
    }

    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;

    const response = await this.makeRequest(`${baseUrl}/sendPoll`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      pollId: response.result.poll.id,
      chatId: response.result.chat.id,
    };
  },
};
