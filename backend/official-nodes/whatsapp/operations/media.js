const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  /**
   * Send a media message (image, document, audio, video)
   */
  async sendMediaMessage(item, mediaType, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const recipientPhone = this.resolveValue(this.getNodeParameter("recipientPhone"), item.json);
    const mediaSource = parameter(this, "mediaSource", "url");
    const caption = this.resolveValue(parameter(this, "caption", ""), item.json);

    if (!recipientPhone) {
      throw new Error("Recipient phone number is required");
    }

    const mediaObject = {};

    if (mediaSource === "url") {
      const mediaUrl = this.resolveValue(this.getNodeParameter("mediaUrl"), item.json);
      if (!mediaUrl) {
        throw new Error("Media URL is required");
      }
      mediaObject.link = mediaUrl;
    } else {
      const mediaId = this.resolveValue(this.getNodeParameter("mediaId"), item.json);
      if (!mediaId) {
        throw new Error("Media ID is required");
      }
      mediaObject.id = mediaId;
    }

    // Add caption for supported media types
    if (caption && ["image", "document", "video"].includes(mediaType)) {
      mediaObject.caption = caption;
    }

    // Add filename for documents
    if (mediaType === "document") {
      const filename = this.resolveValue(parameter(this, "filename", ""), item.json);
      if (filename) {
        mediaObject.filename = filename;
      }
    }

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: this.formatPhoneNumber(recipientPhone),
      type: mediaType,
      [mediaType]: mediaObject,
    };

    this.logger.info(`Sending WhatsApp ${mediaType} message`, {
      to: recipientPhone,
      mediaSource,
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
      messageType: mediaType,
    };
  },

  /**
   * Send a location message
   */
  async sendLocationMessage(item, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const recipientPhone = this.resolveValue(this.getNodeParameter("recipientPhone"), item.json);
    const latitude = this.resolveValue(this.getNodeParameter("latitude"), item.json);
    const longitude = this.resolveValue(this.getNodeParameter("longitude"), item.json);
    const locationName = this.resolveValue(parameter(this, "locationName", ""), item.json);
    const address = this.resolveValue(parameter(this, "address", ""), item.json);

    if (!recipientPhone || !latitude || !longitude) {
      throw new Error("Recipient phone number, latitude, and longitude are required");
    }

    const locationObject = {
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
    };

    if (locationName) {
      locationObject.name = locationName;
    }
    if (address) {
      locationObject.address = address;
    }

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: this.formatPhoneNumber(recipientPhone),
      type: "location",
      location: locationObject,
    };

    this.logger.info("Sending WhatsApp location message", {
      to: recipientPhone,
      latitude,
      longitude,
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
      messageType: "location",
    };
  },


  /**
   * Send interactive buttons message
   */
  async sendInteractiveButtons(item, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const recipientPhone = this.resolveValue(this.getNodeParameter("recipientPhone"), item.json);
    const headerText = this.resolveValue(parameter(this, "headerText", ""), item.json);
    const bodyText = this.resolveValue(this.getNodeParameter("bodyText"), item.json);
    const footerText = this.resolveValue(parameter(this, "footerText", ""), item.json);
    const buttonsParam = this.getNodeParameter("buttons");

    if (!recipientPhone || !bodyText) {
      throw new Error("Recipient phone number and body text are required");
    }

    const buttons = typeof buttonsParam === "string" ? JSON.parse(buttonsParam) : buttonsParam;

    if (!buttons || buttons.length === 0 || buttons.length > 3) {
      throw new Error("Buttons are required (1-3 buttons allowed)");
    }

    const interactive = {
      type: "button",
      body: {
        text: bodyText,
      },
      action: {
        buttons: buttons,
      },
    };

    if (headerText) {
      interactive.header = {
        type: "text",
        text: headerText,
      };
    }

    if (footerText) {
      interactive.footer = {
        text: footerText,
      };
    }

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: this.formatPhoneNumber(recipientPhone),
      type: "interactive",
      interactive: interactive,
    };

    this.logger.info("Sending WhatsApp interactive buttons", {
      to: recipientPhone,
      buttonCount: buttons.length,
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
      messageType: "interactive_buttons",
    };
  },

  /**
   * Send interactive list message
   */
  async sendInteractiveList(item, baseUrl, accessToken, timeout, maxRetries, retryDelay) {
    const recipientPhone = this.resolveValue(this.getNodeParameter("recipientPhone"), item.json);
    const headerText = this.resolveValue(parameter(this, "headerText", ""), item.json);
    const bodyText = this.resolveValue(this.getNodeParameter("bodyText"), item.json);
    const footerText = this.resolveValue(parameter(this, "footerText", ""), item.json);
    const buttonText = this.resolveValue(this.getNodeParameter("buttonText"), item.json);
    const sectionsParam = this.getNodeParameter("sections");

    if (!recipientPhone || !bodyText || !buttonText) {
      throw new Error("Recipient phone number, body text, and button text are required");
    }

    const sections = typeof sectionsParam === "string" ? JSON.parse(sectionsParam) : sectionsParam;

    if (!sections || sections.length === 0) {
      throw new Error("At least one section is required");
    }

    const interactive = {
      type: "list",
      body: {
        text: bodyText,
      },
      action: {
        button: buttonText,
        sections: sections,
      },
    };

    if (headerText) {
      interactive.header = {
        type: "text",
        text: headerText,
      };
    }

    if (footerText) {
      interactive.footer = {
        text: footerText,
      };
    }

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: this.formatPhoneNumber(recipientPhone),
      type: "interactive",
      interactive: interactive,
    };

    this.logger.info("Sending WhatsApp interactive list", {
      to: recipientPhone,
      sectionCount: sections.length,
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
      messageType: "interactive_list",
    };
  },
};
