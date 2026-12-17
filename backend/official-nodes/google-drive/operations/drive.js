const { google } = require("googleapis");
const fs = require("fs");
const path = require("path");

module.exports = {

    execute: async function (inputData) {
        const items = inputData.main?.[0] || [];
        const results = [];

        // If no input items, create a default item
        const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

        // Get settings
        const continueOnFail = this.settings?.continueOnFail ?? false;
        const timeout = this.settings?.timeout ?? 30000;

        // Get credentials and create auth
        let auth;
        let credentialType;
        try {
            // Get the credential that was selected by the user
            let credentials = null;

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
                throw new Error("No Google Drive credentials found. Please configure either OAuth2 or Service Account credentials.");
            }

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
            } else {
                throw new Error("Invalid credential type");
            }
        } catch (error) {
            throw new Error(`Failed to get credentials: ${error.message}`);
        }

        // Create Drive API client
        const drive = google.drive({ version: "v3", auth, timeout });

        const operation = await this.getNodeParameter("operation");

        for (const item of itemsToProcess) {
            try {
                let result;

                switch (operation) {
                    case "list": {
                        const folderId = await this.getNodeParameter("folderId");
                        const query = await this.getNodeParameter("query");
                        const maxResults = await this.getNodeParameter("maxResults");
                        const includeTrashed = await this.getNodeParameter("includeTrashed");

                        let searchQuery = query || "";

                        // Add folder filter if specified
                        if (folderId) {
                            searchQuery = searchQuery ?
                                `'${folderId}' in parents and (${searchQuery})` :
                                `'${folderId}' in parents`;
                        }

                        // Add trashed filter
                        if (!includeTrashed) {
                            searchQuery = searchQuery ?
                                `${searchQuery} and trashed=false` :
                                "trashed=false";
                        }

                        const response = await drive.files.list({
                            q: searchQuery,
                            pageSize: Math.min(maxResults, 1000),
                            fields: "files(id,name,mimeType,size,createdTime,modifiedTime,parents,webViewLink,webContentLink,thumbnailLink,owners,shared)"
                        });

                        result = {
                            ...item.json,
                            files: response.data.files || [],
                            totalFiles: response.data.files?.length || 0
                        };
                        break;
                    }

                    case "upload": {
                        const filePath = await this.getNodeParameter("filePath");
                        const fileName = await this.getNodeParameter("fileName");
                        const folderId = await this.getNodeParameter("folderId");

                        if (!fs.existsSync(filePath)) {
                            throw new Error(`File not found: ${filePath}`);
                        }

                        const fileStats = fs.statSync(filePath);
                        const finalFileName = fileName || path.basename(filePath);

                        const fileMetadata = {
                            name: finalFileName,
                            parents: folderId ? [folderId] : undefined
                        };

                        const media = {
                            body: fs.createReadStream(filePath)
                        };

                        const response = await drive.files.create({
                            resource: fileMetadata,
                            media: media,
                            fields: "id,name,mimeType,size,webViewLink,webContentLink"
                        });

                        result = {
                            ...item.json,
                            file: response.data,
                            uploaded: true,
                            originalPath: filePath,
                            fileSize: fileStats.size
                        };
                        break;
                    }

                    case "download": {
                        const fileId = await this.getNodeParameter("fileId");
                        const downloadPath = await this.getNodeParameter("downloadPath");

                        // Get file metadata first
                        const fileInfo = await drive.files.get({
                            fileId: fileId,
                            fields: "id,name,mimeType,size"
                        });

                        const mimeType = fileInfo.data.mimeType;
                        const isGoogleWorkspaceFile = mimeType && mimeType.startsWith('application/vnd.google-apps.');

                        let response;
                        let exportedMimeType = mimeType;

                        if (isGoogleWorkspaceFile) {
                            // Google Workspace file - use export endpoint
                            // Map Google Workspace types to export formats
                            const exportMimeTypes = {
                                'application/vnd.google-apps.document': 'application/pdf',
                                'application/vnd.google-apps.spreadsheet': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                'application/vnd.google-apps.presentation': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                                'application/vnd.google-apps.drawing': 'application/pdf',
                                'application/vnd.google-apps.script': 'application/vnd.google-apps.script+json',
                                'application/vnd.google-apps.form': 'application/zip',
                            };

                            exportedMimeType = exportMimeTypes[mimeType] || 'application/pdf';

                            this.logger?.info(`[GoogleDrive] Exporting Google Workspace file (${mimeType}) as ${exportedMimeType}`);

                            response = await drive.files.export({
                                fileId: fileId,
                                mimeType: exportedMimeType
                            }, { responseType: "stream" });
                        } else {
                            // Regular file - use standard download
                            response = await drive.files.get({
                                fileId: fileId,
                                alt: "media"
                            }, { responseType: "stream" });
                        }

                        // Collect file content
                        const chunks = [];
                        for await (const chunk of response.data) {
                            chunks.push(chunk);
                        }
                        const content = Buffer.concat(chunks);

                        // Convert content to base64 for output
                        const base64Content = content.toString('base64');

                        if (downloadPath) {
                            // Save to file
                            fs.writeFileSync(downloadPath, content);

                            result = {
                                ...item.json,
                                file: fileInfo.data,
                                downloaded: true,
                                downloadPath: downloadPath,
                                content: base64Content,
                                contentType: exportedMimeType,
                                isGoogleWorkspaceFile: isGoogleWorkspaceFile,
                                exportedAs: isGoogleWorkspaceFile ? exportedMimeType : undefined
                            };
                        } else {
                            // Return content as base64 in json output for next nodes
                            result = {
                                ...item.json,
                                file: fileInfo.data,
                                content: base64Content,
                                contentType: exportedMimeType,
                                isGoogleWorkspaceFile: isGoogleWorkspaceFile,
                                exportedAs: isGoogleWorkspaceFile ? exportedMimeType : undefined
                            };
                        }

                        this.logger?.info(`[GoogleDrive] Download completed`, {
                            fileName: fileInfo.data.name,
                            mimeType: exportedMimeType,
                            fileSize: content.length,
                            base64Length: base64Content.length,
                            isGoogleWorkspaceFile
                        });

                        // No need for separate binary structure - content field is enough
                        break;
                        break;
                    }

                    case "delete": {
                        const fileId = await this.getNodeParameter("fileId");

                        await drive.files.delete({
                            fileId: fileId
                        });

                        result = {
                            ...item.json,
                            deleted: true,
                            fileId: fileId
                        };
                        break;
                    }

                    case "createFolder": {
                        const folderName = await this.getNodeParameter("fileName");
                        const parentFolderId = await this.getNodeParameter("folderId");

                        if (!folderName) {
                            throw new Error("Folder name is required");
                        }

                        const fileMetadata = {
                            name: folderName,
                            mimeType: "application/vnd.google-apps.folder",
                            parents: parentFolderId ? [parentFolderId] : undefined
                        };

                        const response = await drive.files.create({
                            resource: fileMetadata,
                            fields: "id,name,webViewLink"
                        });

                        result = {
                            ...item.json,
                            folder: response.data,
                            created: true
                        };
                        break;
                    }

                    case "getInfo": {
                        const fileId = await this.getNodeParameter("fileId");

                        const response = await drive.files.get({
                            fileId: fileId,
                            fields: "id,name,mimeType,size,createdTime,modifiedTime,parents,webViewLink,webContentLink,thumbnailLink,owners,shared,permissions"
                        });

                        result = {
                            ...item.json,
                            file: response.data
                        };
                        break;
                    }

                    case "share": {
                        const fileId = await this.getNodeParameter("fileId");
                        const shareType = await this.getNodeParameter("shareType");
                        const role = await this.getNodeParameter("role");

                        let permission = {
                            role: role
                        };

                        if (shareType === "anyone") {
                            permission.type = "anyone";
                        } else if (shareType === "user") {
                            const emailAddress = await this.getNodeParameter("emailAddress");
                            permission.type = "user";
                            permission.emailAddress = emailAddress;
                        } else if (shareType === "domain") {
                            const domain = await this.getNodeParameter("domain");
                            permission.type = "domain";
                            permission.domain = domain;
                        }

                        const response = await drive.permissions.create({
                            fileId: fileId,
                            resource: permission,
                            fields: "id,type,role,emailAddress,domain"
                        });

                        // Get the file's web view link
                        const fileInfo = await drive.files.get({
                            fileId: fileId,
                            fields: "webViewLink,webContentLink"
                        });

                        result = {
                            ...item.json,
                            shared: true,
                            permission: response.data,
                            fileId: fileId,
                            webViewLink: fileInfo.data.webViewLink,
                            webContentLink: fileInfo.data.webContentLink
                        };
                        break;
                    }

                    case "copy": {
                        const fileId = await this.getNodeParameter("fileId");
                        const fileName = await this.getNodeParameter("fileName");

                        const copyMetadata = {
                            name: fileName
                        };

                        const response = await drive.files.copy({
                            fileId: fileId,
                            resource: copyMetadata,
                            fields: "id,name,webViewLink,webContentLink"
                        });

                        result = {
                            ...item.json,
                            copied: true,
                            originalFileId: fileId,
                            newFile: response.data
                        };
                        break;
                    }

                    case "move": {
                        const fileId = await this.getNodeParameter("fileId");
                        const targetFolderId = await this.getNodeParameter("targetFolderId");

                        // Get current parents
                        const file = await drive.files.get({
                            fileId: fileId,
                            fields: "parents"
                        });

                        const previousParents = file.data.parents ? file.data.parents.join(",") : "";

                        // Move file
                        const response = await drive.files.update({
                            fileId: fileId,
                            addParents: targetFolderId,
                            removeParents: previousParents,
                            fields: "id,name,parents"
                        });

                        result = {
                            ...item.json,
                            moved: true,
                            fileId: fileId,
                            newParents: response.data.parents,
                            previousParents: previousParents.split(",").filter(p => p)
                        };
                        break;
                    }

                    default:
                        throw new Error(`Unknown operation: ${operation}`);
                }

                results.push({ json: result });

            } catch (error) {
                this.logger.error(`[GoogleDrive] Error in operation ${operation}:`, error.message);

                if (continueOnFail) {
                    results.push({
                        json: {
                            ...item.json,
                            error: true,
                            errorMessage: error.message,
                            errorDetails: error.toString()
                        }
                    });
                } else {
                    throw error;
                }
            }
        }

        return [{ main: results }];
    },
};
