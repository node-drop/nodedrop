module.exports = {

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select WhatsApp Business API credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["whatsapp"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      default: "sendText",
      description: "Operation to perform",
      options: [
        {
          name: "Send Text Message",
          value: "sendText",
          description: "Send a plain text message",
        },
        {
          name: "Send Template Message",
          value: "sendTemplate",
          description: "Send a pre-approved template message",
        },
        {
          name: "Send Image",
          value: "sendImage",
          description: "Send an image message",
        },
        {
          name: "Send Document",
          value: "sendDocument",
          description: "Send a document/file",
        },
        {
          name: "Send Audio",
          value: "sendAudio",
          description: "Send an audio message",
        },
        {
          name: "Send Video",
          value: "sendVideo",
          description: "Send a video message",
        },
        {
          name: "Send Location",
          value: "sendLocation",
          description: "Send a location pin",
        },
        {
          name: "Send Interactive Buttons",
          value: "sendButtons",
          description: "Send message with reply buttons",
        },
        {
          name: "Send Interactive List",
          value: "sendList",
          description: "Send message with a list menu",
        },
        {
          name: "Mark as Read",
          value: "markAsRead",
          description: "Mark a message as read",
        },
      ],
    },

    // Recipient phone number (common to most operations)
    {
      displayName: "Recipient Phone Number",
      name: "recipientPhone",
      type: "expression",
      required: true,
      default: "",
      placeholder: "14155238886 or {{json.phone}}",
      description: "Recipient phone number with country code (no + or spaces)",
      displayOptions: {
        show: {
          operation: ["sendText", "sendTemplate", "sendImage", "sendDocument", "sendAudio", "sendVideo", "sendLocation", "sendButtons", "sendList"],
        },
      },
    },

    // Text message fields
    {
      displayName: "Message",
      name: "message",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Hello! How can I help you? or {{json.message}}",
      description: "Text message to send. Supports template expressions.",
      displayOptions: {
        show: {
          operation: ["sendText"],
        },
      },
    },
    {
      displayName: "Preview URL",
      name: "previewUrl",
      type: "boolean",
      default: false,
      description: "Enable URL preview in the message",
      displayOptions: {
        show: {
          operation: ["sendText"],
        },
      },
    },

    // Template message fields
    {
      displayName: "Template Name",
      name: "templateName",
      type: "expression",
      required: true,
      default: "",
      placeholder: "hello_world or {{json.template}}",
      description: "Name of the approved message template",
      displayOptions: {
        show: {
          operation: ["sendTemplate"],
        },
      },
    },
    {
      displayName: "Template Language",
      name: "templateLanguage",
      type: "expression",
      default: "en_US",
      placeholder: "en_US",
      description: "Language code for the template",
      displayOptions: {
        show: {
          operation: ["sendTemplate"],
        },
      },
    },
    {
      displayName: "Template Components",
      name: "templateComponents",
      type: "json",
      default: "[]",
      placeholder: '[{"type": "body", "parameters": [{"type": "text", "text": "John"}]}]',
      description: "Template components with parameters (JSON array)",
      displayOptions: {
        show: {
          operation: ["sendTemplate"],
        },
      },
    },

    // Media fields (Image, Document, Audio, Video)
    {
      displayName: "Media Source",
      name: "mediaSource",
      type: "options",
      default: "url",
      description: "Source of the media file",
      options: [
        {
          name: "URL",
          value: "url",
          description: "Public URL of the media file",
        },
        {
          name: "Media ID",
          value: "id",
          description: "WhatsApp Media ID (previously uploaded)",
        },
      ],
      displayOptions: {
        show: {
          operation: ["sendImage", "sendDocument", "sendAudio", "sendVideo"],
        },
      },
    },
    {
      displayName: "Media URL",
      name: "mediaUrl",
      type: "expression",
      required: true,
      default: "",
      placeholder: "https://example.com/image.jpg or {{json.imageUrl}}",
      description: "Public URL of the media file",
      displayOptions: {
        show: {
          operation: ["sendImage", "sendDocument", "sendAudio", "sendVideo"],
          mediaSource: ["url"],
        },
      },
    },
    {
      displayName: "Media ID",
      name: "mediaId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "1234567890 or {{json.mediaId}}",
      description: "WhatsApp Media ID",
      displayOptions: {
        show: {
          operation: ["sendImage", "sendDocument", "sendAudio", "sendVideo"],
          mediaSource: ["id"],
        },
      },
    },
    {
      displayName: "Caption",
      name: "caption",
      type: "expression",
      default: "",
      placeholder: "Check out this image! or {{json.caption}}",
      description: "Caption for the media (optional)",
      displayOptions: {
        show: {
          operation: ["sendImage", "sendDocument", "sendVideo"],
        },
      },
    },
    {
      displayName: "Filename",
      name: "filename",
      type: "expression",
      default: "",
      placeholder: "document.pdf or {{json.filename}}",
      description: "Filename for the document",
      displayOptions: {
        show: {
          operation: ["sendDocument"],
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
          operation: ["sendLocation"],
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
          operation: ["sendLocation"],
        },
      },
    },
    {
      displayName: "Location Name",
      name: "locationName",
      type: "expression",
      default: "",
      placeholder: "Our Office or {{json.locationName}}",
      description: "Name of the location (optional)",
      displayOptions: {
        show: {
          operation: ["sendLocation"],
        },
      },
    },
    {
      displayName: "Address",
      name: "address",
      type: "expression",
      default: "",
      placeholder: "123 Main St, City or {{json.address}}",
      description: "Address of the location (optional)",
      displayOptions: {
        show: {
          operation: ["sendLocation"],
        },
      },
    },

    // Interactive Buttons fields
    {
      displayName: "Header Text",
      name: "headerText",
      type: "expression",
      default: "",
      placeholder: "Welcome! or {{json.header}}",
      description: "Header text for the interactive message (optional)",
      displayOptions: {
        show: {
          operation: ["sendButtons", "sendList"],
        },
      },
    },
    {
      displayName: "Body Text",
      name: "bodyText",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Please select an option or {{json.body}}",
      description: "Main body text of the message",
      displayOptions: {
        show: {
          operation: ["sendButtons", "sendList"],
        },
      },
    },
    {
      displayName: "Footer Text",
      name: "footerText",
      type: "expression",
      default: "",
      placeholder: "Powered by Node-Drop or {{json.footer}}",
      description: "Footer text (optional)",
      displayOptions: {
        show: {
          operation: ["sendButtons", "sendList"],
        },
      },
    },
    {
      displayName: "Buttons",
      name: "buttons",
      type: "json",
      required: true,
      default: '[{"type": "reply", "reply": {"id": "btn1", "title": "Option 1"}}]',
      placeholder: '[{"type": "reply", "reply": {"id": "btn1", "title": "Yes"}}, {"type": "reply", "reply": {"id": "btn2", "title": "No"}}]',
      description: "Array of button objects (max 3 buttons)",
      displayOptions: {
        show: {
          operation: ["sendButtons"],
        },
      },
    },

    // Interactive List fields
    {
      displayName: "Button Text",
      name: "buttonText",
      type: "expression",
      required: true,
      default: "View Options",
      placeholder: "View Options or {{json.buttonText}}",
      description: "Text for the list button",
      displayOptions: {
        show: {
          operation: ["sendList"],
        },
      },
    },
    {
      displayName: "Sections",
      name: "sections",
      type: "json",
      required: true,
      default: '[{"title": "Section 1", "rows": [{"id": "row1", "title": "Option 1", "description": "Description"}]}]',
      placeholder: '[{"title": "Products", "rows": [{"id": "prod1", "title": "Product A"}]}]',
      description: "Array of section objects with rows",
      displayOptions: {
        show: {
          operation: ["sendList"],
        },
      },
    },

    // Mark as Read fields
    {
      displayName: "Message ID",
      name: "messageId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "wamid.xxx or {{json.messageId}}",
      description: "ID of the message to mark as read",
      displayOptions: {
        show: {
          operation: ["markAsRead"],
        },
      },
    },

    // Options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional configuration options",
      options: [
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
        {
          displayName: "Max Retries",
          name: "maxRetries",
          type: "number",
          default: 3,
          description: "Number of retry attempts for rate limits",
        },
        {
          displayName: "Retry Delay (ms)",
          name: "retryDelay",
          type: "number",
          default: 1000,
          description: "Initial delay between retries (exponential backoff)",
        },
      ],
    },
  ],
};
