module.exports = {

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Telegram Bot API credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["telegram"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      default: "sendMessage",
      description: "Operation to perform",
      options: [
        { name: "Send Text Message", value: "sendMessage", description: "Send a text message" },
        { name: "Send Photo", value: "sendPhoto", description: "Send a photo" },
        { name: "Send Document", value: "sendDocument", description: "Send a document/file" },
        { name: "Send Audio", value: "sendAudio", description: "Send an audio file" },
        { name: "Send Video", value: "sendVideo", description: "Send a video" },
        { name: "Send Animation", value: "sendAnimation", description: "Send a GIF animation" },
        { name: "Send Voice", value: "sendVoice", description: "Send a voice message" },
        { name: "Send Location", value: "sendLocation", description: "Send a location" },
        { name: "Send Venue", value: "sendVenue", description: "Send a venue with address" },
        { name: "Send Contact", value: "sendContact", description: "Send a contact" },
        { name: "Send Poll", value: "sendPoll", description: "Send a poll" },
        { name: "Edit Message", value: "editMessage", description: "Edit an existing message" },
        { name: "Delete Message", value: "deleteMessage", description: "Delete a message" },
        { name: "Pin Message", value: "pinMessage", description: "Pin a message in chat" },
        { name: "Unpin Message", value: "unpinMessage", description: "Unpin a message" },
        { name: "Forward Message", value: "forwardMessage", description: "Forward a message" },
        { name: "Send Chat Action", value: "sendChatAction", description: "Send typing indicator" },
      ],
    },

    // Chat ID (common)
    {
      displayName: "Chat ID",
      name: "chatId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123456789 or @channelname or {{json.chatId}}",
      description: "Unique identifier for the target chat or @username of channel",
      displayOptions: {
        hide: {
          operation: ["forwardMessage"],
        },
      },
    },

    // Text message fields
    {
      displayName: "Message Text",
      name: "text",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Hello! or {{json.message}}",
      description: "Text of the message to send",
      displayOptions: {
        show: {
          operation: ["sendMessage", "editMessage"],
        },
      },
    },
    {
      displayName: "Parse Mode",
      name: "parseMode",
      type: "options",
      default: "None",
      description: "Formatting mode for the message",
      options: [
        { name: "None", value: "None" },
        { name: "Markdown", value: "Markdown" },
        { name: "MarkdownV2", value: "MarkdownV2" },
        { name: "HTML", value: "HTML" },
      ],
      displayOptions: {
        show: {
          operation: ["sendMessage", "sendPhoto", "sendDocument", "sendAudio", "sendVideo", "sendAnimation", "sendVoice", "editMessage"],
        },
      },
    },

    // Media fields
    {
      displayName: "Media Source",
      name: "mediaSource",
      type: "options",
      default: "url",
      description: "Source of the media file",
      options: [
        { name: "URL", value: "url", description: "Public URL of the file" },
        { name: "File ID", value: "fileId", description: "Telegram file_id (previously sent)" },
      ],
      displayOptions: {
        show: {
          operation: ["sendPhoto", "sendDocument", "sendAudio", "sendVideo", "sendAnimation", "sendVoice"],
        },
      },
    },
    {
      displayName: "Media URL",
      name: "mediaUrl",
      type: "expression",
      required: true,
      default: "",
      placeholder: "https://example.com/image.jpg or {{json.url}}",
      description: "Public URL of the media file",
      displayOptions: {
        show: {
          operation: ["sendPhoto", "sendDocument", "sendAudio", "sendVideo", "sendAnimation", "sendVoice"],
          mediaSource: ["url"],
        },
      },
    },
    {
      displayName: "File ID",
      name: "fileId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "AgACAgIAAxk... or {{json.fileId}}",
      description: "Telegram file_id of a previously sent file",
      displayOptions: {
        show: {
          operation: ["sendPhoto", "sendDocument", "sendAudio", "sendVideo", "sendAnimation", "sendVoice"],
          mediaSource: ["fileId"],
        },
      },
    },
    {
      displayName: "Caption",
      name: "caption",
      type: "expression",
      default: "",
      placeholder: "Check this out! or {{json.caption}}",
      description: "Caption for the media (optional)",
      displayOptions: {
        show: {
          operation: ["sendPhoto", "sendDocument", "sendAudio", "sendVideo", "sendAnimation"],
        },
      },
    },

    // Location fields
    {
      displayName: "Latitude",
      name: "latitude",
      type: "expression",
      required: true,
      default: "",
      placeholder: "37.7749 or {{json.lat}}",
      description: "Latitude of the location",
      displayOptions: {
        show: {
          operation: ["sendLocation", "sendVenue"],
        },
      },
    },
    {
      displayName: "Longitude",
      name: "longitude",
      type: "expression",
      required: true,
      default: "",
      placeholder: "-122.4194 or {{json.lng}}",
      description: "Longitude of the location",
      displayOptions: {
        show: {
          operation: ["sendLocation", "sendVenue"],
        },
      },
    },

    // Venue fields
    {
      displayName: "Venue Title",
      name: "venueTitle",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Coffee Shop or {{json.title}}",
      description: "Name of the venue",
      displayOptions: {
        show: {
          operation: ["sendVenue"],
        },
      },
    },
    {
      displayName: "Venue Address",
      name: "venueAddress",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123 Main St or {{json.address}}",
      description: "Address of the venue",
      displayOptions: {
        show: {
          operation: ["sendVenue"],
        },
      },
    },

    // Contact fields
    {
      displayName: "Phone Number",
      name: "phoneNumber",
      type: "expression",
      required: true,
      default: "",
      placeholder: "+14155238886 or {{json.phone}}",
      description: "Contact's phone number",
      displayOptions: {
        show: {
          operation: ["sendContact"],
        },
      },
    },
    {
      displayName: "First Name",
      name: "firstName",
      type: "expression",
      required: true,
      default: "",
      placeholder: "John or {{json.firstName}}",
      description: "Contact's first name",
      displayOptions: {
        show: {
          operation: ["sendContact"],
        },
      },
    },
    {
      displayName: "Last Name",
      name: "lastName",
      type: "expression",
      default: "",
      placeholder: "Doe or {{json.lastName}}",
      description: "Contact's last name (optional)",
      displayOptions: {
        show: {
          operation: ["sendContact"],
        },
      },
    },

    // Poll fields
    {
      displayName: "Poll Question",
      name: "pollQuestion",
      type: "expression",
      required: true,
      default: "",
      placeholder: "What's your favorite color? or {{json.question}}",
      description: "Poll question (1-300 characters)",
      displayOptions: {
        show: {
          operation: ["sendPoll"],
        },
      },
    },
    {
      displayName: "Poll Options",
      name: "pollOptions",
      type: "json",
      required: true,
      default: '["Option 1", "Option 2", "Option 3"]',
      placeholder: '["Red", "Blue", "Green"]',
      description: "Array of poll options (2-10 options)",
      displayOptions: {
        show: {
          operation: ["sendPoll"],
        },
      },
    },
    {
      displayName: "Poll Type",
      name: "pollType",
      type: "options",
      default: "regular",
      description: "Type of poll",
      options: [
        { name: "Regular Poll", value: "regular" },
        { name: "Quiz", value: "quiz" },
      ],
      displayOptions: {
        show: {
          operation: ["sendPoll"],
        },
      },
    },
    {
      displayName: "Correct Option (Quiz)",
      name: "correctOption",
      type: "number",
      default: 0,
      description: "0-based index of the correct answer (for quiz)",
      displayOptions: {
        show: {
          operation: ["sendPoll"],
          pollType: ["quiz"],
        },
      },
    },
    {
      displayName: "Anonymous",
      name: "isAnonymous",
      type: "boolean",
      default: true,
      description: "Whether the poll is anonymous",
      displayOptions: {
        show: {
          operation: ["sendPoll"],
        },
      },
    },

    // Message ID fields (for edit/delete/pin/forward)
    {
      displayName: "Message ID",
      name: "messageId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123 or {{json.messageId}}",
      description: "ID of the message",
      displayOptions: {
        show: {
          operation: ["editMessage", "deleteMessage", "pinMessage", "unpinMessage", "forwardMessage"],
        },
      },
    },

    // Forward fields
    {
      displayName: "From Chat ID",
      name: "fromChatId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123456789 or {{json.fromChatId}}",
      description: "Chat ID where the original message is",
      displayOptions: {
        show: {
          operation: ["forwardMessage"],
        },
      },
    },
    {
      displayName: "To Chat ID",
      name: "toChatId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "987654321 or {{json.toChatId}}",
      description: "Chat ID to forward the message to",
      displayOptions: {
        show: {
          operation: ["forwardMessage"],
        },
      },
    },

    // Chat action
    {
      displayName: "Action",
      name: "chatAction",
      type: "options",
      default: "typing",
      description: "Type of action to broadcast",
      options: [
        { name: "Typing", value: "typing" },
        { name: "Upload Photo", value: "upload_photo" },
        { name: "Upload Video", value: "upload_video" },
        { name: "Upload Audio", value: "upload_audio" },
        { name: "Upload Document", value: "upload_document" },
        { name: "Find Location", value: "find_location" },
        { name: "Record Video", value: "record_video" },
        { name: "Record Voice", value: "record_voice" },
      ],
      displayOptions: {
        show: {
          operation: ["sendChatAction"],
        },
      },
    },

    // Inline Keyboard
    {
      displayName: "Inline Keyboard",
      name: "inlineKeyboard",
      type: "json",
      default: "",
      placeholder: '[[{"text": "Button", "callback_data": "btn1"}]]',
      description: "Inline keyboard buttons (JSON array of arrays)",
      displayOptions: {
        show: {
          operation: ["sendMessage", "sendPhoto", "sendDocument", "sendVideo", "editMessage"],
        },
      },
    },

    // Additional options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional options",
      options: [
        {
          displayName: "Disable Notification",
          name: "disableNotification",
          type: "boolean",
          default: false,
          description: "Send message silently",
        },
        {
          displayName: "Protect Content",
          name: "protectContent",
          type: "boolean",
          default: false,
          description: "Protect message from forwarding and saving",
        },
        {
          displayName: "Reply To Message ID",
          name: "replyToMessageId",
          type: "number",
          default: 0,
          description: "ID of the message to reply to",
        },
        {
          displayName: "Disable Web Preview",
          name: "disableWebPreview",
          type: "boolean",
          default: false,
          description: "Disable link previews for links in this message",
        },
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
      ],
    },
  ],
};
