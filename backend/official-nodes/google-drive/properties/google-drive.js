const path = require("path");

module.exports = {
    properties: [
        {
            displayName: "Authentication",
            name: "authentication",
            type: "credential",
            required: true,
            default: "",
            description: "Select Google Drive credentials",
            placeholder: "Select credentials...",
            allowedTypes: ["googleDriveServiceAccount", "googleOAuth2"]
        },
        {
            displayName: "Operation",
            name: "operation",
            type: "options",
            default: "list",
            required: true,
            options: [
                {
                    name: "List Files",
                    value: "list",
                    description: "List files and folders"
                },
                {
                    name: "Upload File",
                    value: "upload",
                    description: "Upload a file to Google Drive"
                },
                {
                    name: "Download File",
                    value: "download",
                    description: "Download a file from Google Drive"
                },
                {
                    name: "Delete File",
                    value: "delete",
                    description: "Delete a file or folder"
                },
                {
                    name: "Create Folder",
                    value: "createFolder",
                    description: "Create a new folder"
                },
                {
                    name: "Get File Info",
                    value: "getInfo",
                    description: "Get detailed information about a file"
                },
                {
                    name: "Share File",
                    value: "share",
                    description: "Share a file or folder"
                },
                {
                    name: "Copy File",
                    value: "copy",
                    description: "Copy a file"
                },
                {
                    name: "Move File",
                    value: "move",
                    description: "Move a file to a different folder"
                }
            ],
            description: "The operation to perform"
        },
        // List Files options
        {
            displayName: "Folder",
            name: "folderId",
            type: "autocomplete",
            typeOptions: {
                loadOptionsMethod: "getFolders",
            },
            displayOptions: {
                show: {
                    operation: ["list", "upload", "createFolder", "download", "delete", "getInfo", "share", "copy", "move"]
                }
            },
            default: "",
            description: "Select a folder to browse (leave empty for root)",
            placeholder: "Search and select folder..."
        },
        {
            displayName: "Query",
            name: "query",
            type: "string",
            displayOptions: {
                show: {
                    operation: ["list"]
                }
            },
            default: "",
            description: "Search query to filter files (Google Drive search syntax)",
            placeholder: "name contains 'report' and mimeType = 'application/pdf'"
        },
        {
            displayName: "Max Results",
            name: "maxResults",
            type: "number",
            displayOptions: {
                show: {
                    operation: ["list"]
                }
            },
            default: 100,
            description: "Maximum number of files to return"
        },
        {
            displayName: "Include Trashed",
            name: "includeTrashed",
            type: "boolean",
            displayOptions: {
                show: {
                    operation: ["list"]
                }
            },
            default: false,
            description: "Include trashed files in results"
        },
        // File operations
        {
            displayName: "File",
            name: "fileId",
            type: "autocomplete",
            typeOptions: {
                loadOptionsMethod: "getFilesInFolder",
                loadOptionsDependsOn: ["folderId"]
            },
            displayOptions: {
                show: {
                    operation: ["download", "delete", "getInfo", "share", "copy", "move"]
                }
            },
            default: "",
            required: true,
            description: "Select a file to operate on",
            placeholder: "Search and select file..."
        },
        // Upload options
        {
            displayName: "File Path",
            name: "filePath",
            type: "string",
            displayOptions: {
                show: {
                    operation: ["upload"]
                }
            },
            default: "",
            required: true,
            description: "Local path to the file to upload",
            placeholder: "/path/to/file.pdf"
        },
        {
            displayName: "File Name",
            name: "fileName",
            type: "string",
            displayOptions: {
                show: {
                    operation: ["upload", "createFolder", "copy"]
                }
            },
            default: "",
            description: "Name for the file/folder (leave empty to use original name)",
            placeholder: "my-document.pdf"
        },
        // Download options
        {
            displayName: "Download Path",
            name: "downloadPath",
            type: "string",
            displayOptions: {
                show: {
                    operation: ["download"]
                }
            },
            default: "",
            description: "Local path to save the downloaded file (leave empty to return content)",
            placeholder: "/path/to/save/file.pdf"
        },
        // Share options
        {
            displayName: "Share Type",
            name: "shareType",
            type: "options",
            displayOptions: {
                show: {
                    operation: ["share"]
                }
            },
            options: [
                {
                    name: "Anyone with Link",
                    value: "anyone",
                    description: "Anyone with the link can access"
                },
                {
                    name: "Specific Email",
                    value: "user",
                    description: "Share with specific email address"
                },
                {
                    name: "Domain",
                    value: "domain",
                    description: "Share with entire domain"
                }
            ],
            default: "anyone",
            required: true,
            description: "Type of sharing permission"
        },
        {
            displayName: "Email Address",
            name: "emailAddress",
            type: "string",
            displayOptions: {
                show: {
                    operation: ["share"],
                    shareType: ["user"]
                }
            },
            default: "",
            required: true,
            description: "Email address to share with",
            placeholder: "user@example.com"
        },
        {
            displayName: "Domain",
            name: "domain",
            type: "string",
            displayOptions: {
                show: {
                    operation: ["share"],
                    shareType: ["domain"]
                }
            },
            default: "",
            required: true,
            description: "Domain to share with",
            placeholder: "example.com"
        },
        {
            displayName: "Role",
            name: "role",
            type: "options",
            displayOptions: {
                show: {
                    operation: ["share"]
                }
            },
            options: [
                {
                    name: "Viewer",
                    value: "reader",
                    description: "Can view and download"
                },
                {
                    name: "Commenter",
                    value: "commenter",
                    description: "Can view, download, and comment"
                },
                {
                    name: "Editor",
                    value: "writer",
                    description: "Can view, download, comment, and edit"
                }
            ],
            default: "reader",
            required: true,
            description: "Permission level for the shared file"
        },
        // Move options
        {
            displayName: "Target Folder",
            name: "targetFolderId",
            type: "autocomplete",
            typeOptions: {
                loadOptionsMethod: "getFolders",
            },
            displayOptions: {
                show: {
                    operation: ["move"]
                }
            },
            default: "",
            required: true,
            description: "Select the folder to move the file to",
            placeholder: "Search and select target folder..."
        }
    ],
};
