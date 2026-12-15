const { google } = require("googleapis");

const GoogleDriveNode = {
    displayName: "Google Drive",
    name: "google-drive",
    group: ["cloud-storage"],
    version: 1,
    description: "Interact with Google Drive - upload, download, list, and manage files and folders",
    ai: {
        description: "Interact with Google Drive - upload, download, list, and manage files and folders.",
        useCases: [
            "Upload daily report",
            "List files in new folder",
            "Download invoice"
        ],
        tags: ["google", "drive", "file", "storage"],
        rules: [
            "Use service account for backend triggers",
            "Handle binary content for downloads"
        ],
        complexityScore: 2
    },
    icon: "file:icon.svg",
    color: "#eee",
    defaults: {
        name: "Google Drive"
    },
    inputs: ["main"],
    outputs: ["main"],
    credentials: [
        {
            name: "googleDriveServiceAccount",
            required: false
        },
        {
            name: "googleOAuth2",  // Core credential
            displayName: "Google Drive Account",
            required: false,
            properties: [
                {
                    name: "services",
                    value: "google-drive", // Suggest Drive service for this node
                },
            ],
        }
    ],
  ...require("../properties/google-drive"),

    // Custom settings
    settings: {
        timeout: {
            displayName: "Request Timeout (ms)",
            name: "timeout",
            type: "number",
            default: 30000,
            description: "Maximum time to wait for API requests"
        },
        chunkSize: {
            displayName: "Upload Chunk Size (MB)",
            name: "chunkSize",
            type: "number",
            default: 5,
            description: "Chunk size for resumable uploads (1-100 MB)"
        }
    },
  ...require("../operations/drive"),
  ...require("../operations/options"),
};

module.exports = GoogleDriveNode;
