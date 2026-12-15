const { parameter } = require("@nodedrop/node-sdk");

module.exports = {


  async sendMessage(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const text = this.resolveValue(this.getNodeParameter("text"), item.json);
    const parseMode = parameter(this, "parseMode", "None");
    const inlineKeyboard = parameter(this, "inlineKeyboard", "");
    const options = parameter(this, "options", {});

    if (!chatId || !text) {
      throw new Error("Chat ID and message text are required");
    }

    const payload = {
      chat_id: chatId,
      text: text,
    };

    if (parseMode !== "None") payload.parse_mode = parseMode;
    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;
    if (options.replyToMessageId) payload.reply_to_message_id = options.replyToMessageId;
    if (options.disableWebPreview) payload.disable_web_page_preview = true;

    if (inlineKeyboard) {
      const keyboard = typeof inlineKeyboard === "string" ? JSON.parse(inlineKeyboard) : inlineKeyboard;
      payload.reply_markup = { inline_keyboard: keyboard };
    }

    const response = await this.makeRequest(`${baseUrl}/sendMessage`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
      date: response.result.date,
    };
  },


  async editMessage(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const messageId = this.resolveValue(this.getNodeParameter("messageId"), item.json);
    const text = this.resolveValue(this.getNodeParameter("text"), item.json);
    const parseMode = parameter(this, "parseMode", "None");
    const inlineKeyboard = parameter(this, "inlineKeyboard", "");

    if (!chatId || !messageId || !text) {
      throw new Error("Chat ID, message ID, and text are required");
    }

    const payload = {
      chat_id: chatId,
      message_id: parseInt(messageId),
      text: text,
    };

    if (parseMode !== "None") payload.parse_mode = parseMode;

    if (inlineKeyboard) {
      const keyboard = typeof inlineKeyboard === "string" ? JSON.parse(inlineKeyboard) : inlineKeyboard;
      payload.reply_markup = { inline_keyboard: keyboard };
    }

    const response = await this.makeRequest(`${baseUrl}/editMessageText`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
    };
  },

  async deleteMessage(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const messageId = this.resolveValue(this.getNodeParameter("messageId"), item.json);

    if (!chatId || !messageId) {
      throw new Error("Chat ID and message ID are required");
    }

    await this.makeRequest(`${baseUrl}/deleteMessage`, {
      chat_id: chatId,
      message_id: parseInt(messageId),
    }, timeout);

    return { success: true, deleted: true, messageId: parseInt(messageId) };
  },

  async pinMessage(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const messageId = this.resolveValue(this.getNodeParameter("messageId"), item.json);
    const options = parameter(this, "options", {});

    if (!chatId || !messageId) {
      throw new Error("Chat ID and message ID are required");
    }

    const payload = {
      chat_id: chatId,
      message_id: parseInt(messageId),
    };

    if (options.disableNotification) payload.disable_notification = true;

    await this.makeRequest(`${baseUrl}/pinChatMessage`, payload, timeout);

    return { success: true, pinned: true, messageId: parseInt(messageId) };
  },

  async unpinMessage(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const messageId = this.resolveValue(this.getNodeParameter("messageId"), item.json);

    if (!chatId || !messageId) {
      throw new Error("Chat ID and message ID are required");
    }

    await this.makeRequest(`${baseUrl}/unpinChatMessage`, {
      chat_id: chatId,
      message_id: parseInt(messageId),
    }, timeout);

    return { success: true, unpinned: true, messageId: parseInt(messageId) };
  },

  async forwardMessage(item, baseUrl, timeout) {
    const fromChatId = this.resolveValue(this.getNodeParameter("fromChatId"), item.json);
    const toChatId = this.resolveValue(this.getNodeParameter("toChatId"), item.json);
    const messageId = this.resolveValue(this.getNodeParameter("messageId"), item.json);
    const options = parameter(this, "options", {});

    if (!fromChatId || !toChatId || !messageId) {
      throw new Error("From Chat ID, To Chat ID, and message ID are required");
    }

    const payload = {
      chat_id: toChatId,
      from_chat_id: fromChatId,
      message_id: parseInt(messageId),
    };

    if (options.disableNotification) payload.disable_notification = true;
    if (options.protectContent) payload.protect_content = true;

    const response = await this.makeRequest(`${baseUrl}/forwardMessage`, payload, timeout);

    return {
      success: true,
      messageId: response.result.message_id,
      chatId: response.result.chat.id,
    };
  },

  async sendChatAction(item, baseUrl, timeout) {
    const chatId = this.resolveValue(this.getNodeParameter("chatId"), item.json);
    const action = parameter(this, "chatAction", "typing");

    if (!chatId) {
      throw new Error("Chat ID is required");
    }

    await this.makeRequest(`${baseUrl}/sendChatAction`, {
      chat_id: chatId,
      action: action,
    }, timeout);

    return { success: true, action: action, chatId: chatId };
  },
};
