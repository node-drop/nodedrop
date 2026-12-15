const { parameter } = require("@nodedrop/node-sdk");

module.exports = {


  /**
   * Send a text message
   */
  async sendTextMessage(item, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const recipientPhone = this.resolveValue(this.getNodeParameter("recipientPhone"), item.json);
    const message = this.resolveValue(this.getNodeParameter("message"), item.json);
    const previewUrl = parameter(this, "previewUrl", false);

    if (!recipientPhone || !message) {
      throw new Error("Recipient phone number and message are required");
    }

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: this.formatPhoneNumber(recipientPhone),
      type: "text",
      text: {
        preview_url: previewUrl,
        body: message,
      },
    };

    this.logger.info("Sending WhatsApp text message", {
      to: recipientPhone,
      previewUrl,
    });

    const response = await this.makeWhatsAppRequest(
      `${baseUrl}/messages`,
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      messageId: response.messages?.[0]?.id,
      recipientPhone: recipientPhone,
      messageType: "text",
    };
  },

  /**
   * Send a template message
   */
  async sendTemplateMessage(item, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const recipientPhone = this.resolveValue(this.getNodeParameter("recipientPhone"), item.json);
    const templateName = this.resolveValue(this.getNodeParameter("templateName"), item.json);
    const templateLanguage = this.resolveValue(parameter(this, "templateLanguage", "en_US"), item.json);
    const templateComponentsParam = parameter(this, "templateComponents", "[]");

    if (!recipientPhone || !templateName) {
      throw new Error("Recipient phone number and template name are required");
    }

    const components = typeof templateComponentsParam === "string"
      ? JSON.parse(templateComponentsParam)
      : templateComponentsParam;

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: this.formatPhoneNumber(recipientPhone),
      type: "template",
      template: {
        name: templateName,
        language: {
          code: templateLanguage,
        },
      },
    };

    if (components && components.length > 0) {
      payload.template.components = components;
    }

    this.logger.info("Sending WhatsApp template message", {
      to: recipientPhone,
      template: templateName,
      language: templateLanguage,
    });

    const response = await this.makeWhatsAppRequest(
      `${baseUrl}/messages`,
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      messageId: response.messages?.[0]?.id,
      recipientPhone: recipientPhone,
      messageType: "template",
      templateName: templateName,
    };
  },

  /**
   * Mark a message as read
   */
  async markMessageAsRead(item, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const messageId = this.resolveValue(this.getNodeParameter("messageId"), item.json);

    if (!messageId) {
      throw new Error("Message ID is required");
    }

    const payload = {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    };

    this.logger.info("Marking WhatsApp message as read", {
      messageId,
    });

    await this.makeWhatsAppRequest(
      `${baseUrl}/messages`,
      payload,
      accessToken,
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      messageId: messageId,
      status: "read",
    };
  },
};
