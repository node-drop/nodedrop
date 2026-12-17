const { google } = require("googleapis");
const path = require("path");

module.exports = {

    /**
     * Load options methods - dynamically load dropdown options
     */
    loadOptions: {
        /**
         * Get list of folders from Google Drive
         */
        async getFolders() {
            let auth;
            try {
                // Get the credential that was selected by the user
                let credentials = null;
                let credentialType = null;

                // Try service account first
                try {
                    credentials = await this.getCredentials("googleDriveServiceAccount");
                    if (credentials && credentials.serviceAccountEmail && credentials.privateKey) {
                        credentialType = "serviceAccount";
                    }
                } catch (error) {
                    // Service account not available
                }

                // If no service account, try OAuth2 core credential
                if (!credentials || !credentialType) {
                    try {
                        credentials = await this.getCredentials("googleOAuth2");
                        if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
                            credentialType = "oauth2";
                        }
                    } catch (error) {
                        // OAuth2 credential not available
                    }
                }

                if (!credentials || !credentialType) {
                    return [
                        {
                            name: "No credentials configured",
                            value: "",
                            description: "Please configure Google Drive credentials first",
                        },
                    ];
                }

                // Create auth based on credential type
                if (credentialType === "serviceAccount") {
                    auth = new google.auth.JWT(
                        credentials.serviceAccountEmail,
                        null,
                        credentials.privateKey.replace(/\\n/g, '\n'),
                        credentials.scopes || ["https://www.googleapis.com/auth/drive"]
                    );
                } else if (credentialType === "oauth2") {
                    auth = new google.auth.OAuth2(
                        credentials.clientId,
                        credentials.clientSecret
                    );
                    auth.setCredentials({
                        access_token: credentials.accessToken,
                        refresh_token: credentials.refreshToken
                    });
                }

                // Create Drive API client
                const drive = google.drive({ version: "v3", auth });

                // Query to get all folders with parent information
                const response = await drive.files.list({
                    q: "mimeType='application/vnd.google-apps.folder' and trashed=false",
                    pageSize: 1000, // Increased to get more folders
                    fields: "files(id,name,parents)",
                    orderBy: "name"
                });

                const folders = response.data.files || [];

                // Build folder hierarchy
                const folderMap = new Map();
                const rootFolders = [];

                // First pass: create folder map
                folders.forEach(folder => {
                    folderMap.set(folder.id, {
                        id: folder.id,
                        name: folder.name,
                        parents: folder.parents || [],
                        children: [],
                        path: folder.name
                    });
                });

                // Second pass: build hierarchy and paths
                folders.forEach(folder => {
                    const folderData = folderMap.get(folder.id);
                    if (folder.parents && folder.parents.length > 0) {
                        const parentId = folder.parents[0];
                        const parent = folderMap.get(parentId);
                        if (parent) {
                            parent.children.push(folderData);
                            // Build full path
                            folderData.path = `${parent.path}/${folder.name}`;
                        } else {
                            // Parent not in our list (might be root or shared), treat as root level
                            rootFolders.push(folderData);
                        }
                    } else {
                        // No parents, this is a root level folder
                        rootFolders.push(folderData);
                    }
                });

                // Function to recursively build options with indentation
                const buildOptions = (folders, depth = 0) => {
                    const options = [];
                    folders.sort((a, b) => a.name.localeCompare(b.name));

                    folders.forEach(folder => {
                        const indent = "  ".repeat(depth); // 2 spaces per level
                        const icon = depth === 0 ? "📁" : "📂";

                        options.push({
                            name: `${indent}${icon} ${folder.name}`,
                            value: folder.id,
                            description: `Path: ${folder.path}`
                        });

                        // Add children recursively
                        if (folder.children.length > 0) {
                            options.push(...buildOptions(folder.children, depth + 1));
                        }
                    });

                    return options;
                };

                // Start with root folder option
                const options = [
                    {
                        name: "📁 Root (My Drive)",
                        value: "",
                        description: "Root folder of Google Drive"
                    }
                ];

                // Add hierarchical folders
                options.push(...buildOptions(rootFolders));

                return options;

            } catch (error) {
                this.logger?.error("Failed to load folders", { error });

                // Return error message as option
                return [
                    {
                        name: "Error loading folders - check credentials",
                        value: "",
                        description: error.message,
                    },
                ];
            }
        },

        /**
         * Get list of files from Google Drive
         */
        async getFiles() {
            let auth;
            try {
                // Get the credential that was selected by the user
                let credentials = null;
                let credentialType = null;

                // Try service account first
                try {
                    credentials = await this.getCredentials("googleDriveServiceAccount");
                    if (credentials && credentials.serviceAccountEmail && credentials.privateKey) {
                        credentialType = "serviceAccount";
                    }
                } catch (error) {
                    // Service account not available
                }

                // If no service account, try OAuth2 core credential
                if (!credentials || !credentialType) {
                    try {
                        credentials = await this.getCredentials("googleOAuth2");
                        if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
                            credentialType = "oauth2";
                        }
                    } catch (error) {
                        // OAuth2 credential not available
                    }
                }

                if (!credentials || !credentialType) {
                    return [
                        {
                            name: "No credentials configured",
                            value: "",
                            description: "Please configure Google Drive credentials first",
                        },
                    ];
                }

                // Create auth based on credential type
                if (credentialType === "serviceAccount") {
                    auth = new google.auth.JWT(
                        credentials.serviceAccountEmail,
                        null,
                        credentials.privateKey.replace(/\\n/g, '\n'),
                        credentials.scopes || ["https://www.googleapis.com/auth/drive"]
                    );
                } else if (credentialType === "oauth2") {
                    auth = new google.auth.OAuth2(
                        credentials.clientId,
                        credentials.clientSecret
                    );
                    auth.setCredentials({
                        access_token: credentials.accessToken,
                        refresh_token: credentials.refreshToken
                    });
                }

                // Create Drive API client
                const drive = google.drive({ version: "v3", auth });

                // Query to get all files (excluding folders)
                const response = await drive.files.list({
                    q: "mimeType!='application/vnd.google-apps.folder' and trashed=false",
                    pageSize: 100,
                    fields: "files(id,name,mimeType,size)",
                    orderBy: "name"
                });

                const files = response.data.files || [];

                // Format results for dropdown
                return files.map(file => {
                    // Get file icon based on mime type
                    let icon = "📄";
                    if (file.mimeType) {
                        if (file.mimeType.includes("image")) icon = "🖼️";
                        else if (file.mimeType.includes("video")) icon = "🎥";
                        else if (file.mimeType.includes("audio")) icon = "🎵";
                        else if (file.mimeType.includes("pdf")) icon = "📕";
                        else if (file.mimeType.includes("document")) icon = "📝";
                        else if (file.mimeType.includes("spreadsheet")) icon = "📊";
                        else if (file.mimeType.includes("presentation")) icon = "📽️";
                        else if (file.mimeType.includes("zip") || file.mimeType.includes("archive")) icon = "🗜️";
                    }

                    // Format file size
                    let sizeText = "";
                    if (file.size) {
                        const sizeBytes = parseInt(file.size);
                        if (sizeBytes < 1024) sizeText = ` (${sizeBytes} B)`;
                        else if (sizeBytes < 1024 * 1024) sizeText = ` (${Math.round(sizeBytes / 1024)} KB)`;
                        else if (sizeBytes < 1024 * 1024 * 1024) sizeText = ` (${Math.round(sizeBytes / (1024 * 1024))} MB)`;
                        else sizeText = ` (${Math.round(sizeBytes / (1024 * 1024 * 1024))} GB)`;
                    }

                    return {
                        name: `${icon} ${file.name}${sizeText}`,
                        value: file.id,
                        description: `File: ${file.name}`
                    };
                });

            } catch (error) {
                this.logger?.error("Failed to load files", { error });

                // Return error message as option
                return [
                    {
                        name: "Error loading files - check credentials",
                        value: "",
                        description: error.message,
                    },
                ];
            }
        },

        /**
         * Get list of files from a specific folder
         */
        async getFilesInFolder() {
            let auth;
            console.log(`[GoogleDrive] ===== getFilesInFolder method called =====`);
            try {
                // Get the selected folder ID from the form
                const folderId = this.getNodeParameter("folderId") || "";

                // Debug logging
                console.log(`[GoogleDrive] getFilesInFolder called with folderId: "${folderId}"`);
                if (this.logger) {
                    this.logger.info(`[GoogleDrive] getFilesInFolder called with folderId: ${folderId}`);
                }

                // Get the credential that was selected by the user
                let credentials = null;
                let credentialType = null;

                // Try service account first
                try {
                    credentials = await this.getCredentials("googleDriveServiceAccount");
                    if (credentials && credentials.serviceAccountEmail && credentials.privateKey) {
                        credentialType = "serviceAccount";
                    }
                } catch (error) {
                    // Service account not available
                }

                // If no service account, try OAuth2 core credential
                if (!credentials || !credentialType) {
                    try {
                        credentials = await this.getCredentials("googleOAuth2");
                        if (credentials && (credentials.accessToken || (credentials.clientId && credentials.clientSecret))) {
                            credentialType = "oauth2";
                        }
                    } catch (error) {
                        // OAuth2 credential not available
                    }
                }

                if (!credentials || !credentialType) {
                    return [
                        {
                            name: "No credentials configured",
                            value: "",
                            description: "Please configure Google Drive credentials first",
                        },
                    ];
                }

                // Create auth based on credential type
                if (credentialType === "serviceAccount") {
                    auth = new google.auth.JWT(
                        credentials.serviceAccountEmail,
                        null,
                        credentials.privateKey.replace(/\\n/g, '\n'),
                        credentials.scopes || ["https://www.googleapis.com/auth/drive"]
                    );
                } else if (credentialType === "oauth2") {
                    auth = new google.auth.OAuth2(
                        credentials.clientId,
                        credentials.clientSecret
                    );
                    auth.setCredentials({
                        access_token: credentials.accessToken,
                        refresh_token: credentials.refreshToken
                    });
                }

                // Create Drive API client
                const drive = google.drive({ version: "v3", auth });

                // Build query based on folder selection
                let query = "mimeType!='application/vnd.google-apps.folder' and trashed=false";
                if (folderId) {
                    query += ` and '${folderId}' in parents`;
                } else {
                    // If no folder selected, show files in root
                    query += " and 'root' in parents";
                }

                console.log(`[GoogleDrive] Query: ${query}`);

                // Query to get files in the specified folder
                const response = await drive.files.list({
                    q: query,
                    pageSize: 100,
                    fields: "files(id,name,mimeType,size)",
                    orderBy: "name"
                });

                const files = response.data.files || [];
                console.log(`[GoogleDrive] Found ${files.length} files`);

                if (files.length === 0) {
                    const folderName = folderId ? "selected folder" : "root folder";
                    return [
                        {
                            name: `📁 No files found in ${folderName}`,
                            value: "",
                            description: folderId ?
                                "The selected folder is empty or contains only subfolders" :
                                "Root folder is empty or contains only subfolders"
                        }
                    ];
                }

                // Format results for dropdown
                return files.map(file => {
                    // Get file icon based on mime type
                    let icon = "📄";
                    if (file.mimeType) {
                        if (file.mimeType.includes("image")) icon = "🖼️";
                        else if (file.mimeType.includes("video")) icon = "🎥";
                        else if (file.mimeType.includes("audio")) icon = "🎵";
                        else if (file.mimeType.includes("pdf")) icon = "📕";
                        else if (file.mimeType.includes("document")) icon = "📝";
                        else if (file.mimeType.includes("spreadsheet")) icon = "📊";
                        else if (file.mimeType.includes("presentation")) icon = "📽️";
                        else if (file.mimeType.includes("zip") || file.mimeType.includes("archive")) icon = "🗜️";
                    }

                    // Format file size
                    let sizeText = "";
                    if (file.size) {
                        const sizeBytes = parseInt(file.size);
                        if (sizeBytes < 1024) sizeText = ` (${sizeBytes} B)`;
                        else if (sizeBytes < 1024 * 1024) sizeText = ` (${Math.round(sizeBytes / 1024)} KB)`;
                        else if (sizeBytes < 1024 * 1024 * 1024) sizeText = ` (${Math.round(sizeBytes / (1024 * 1024))} MB)`;
                        else sizeText = ` (${Math.round(sizeBytes / (1024 * 1024 * 1024))} GB)`;
                    }

                    return {
                        name: `${icon} ${file.name}${sizeText}`,
                        value: file.id,
                        description: `File: ${file.name}`
                    };
                });

            } catch (error) {
                if (this.logger) {
                    this.logger.error("Failed to load files in folder", { error: error.message, folderId: this.getNodeParameter("folderId") });
                }

                // Return error message as option
                return [
                    {
                        name: "❌ Error loading files",
                        value: "",
                        description: `Failed to load files: ${error.message}`,
                    },
                ];
            }
        },
    },
};
