const { parameter } = require("@nodedrop/node-sdk");
/**
 * File Node - Handle file operations in workflows
 */

const fs = require('fs').promises;
const path = require('path');

const FileNode = {
  displayName: "File",
  name: "file",
  group: ["utility"],
  version: 1,
  description: "Read, write, and manage files in your workflows",
  icon: "file:icon.svg",
  color: "#FF6B6B",
  defaults: {
    name: "File",
  },
  inputs: ["main"],
  outputs: ["main"],
  properties: [
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      default: "read",
      required: true,
      options: [
        {
          name: "Read File",
          value: "read",
          description: "Read content from a file",
        },
        {
          name: "Write File",
          value: "write",
          description: "Write content to a file",
        },
        {
          name: "Append to File",
          value: "append",
          description: "Append content to an existing file",
        },
        {
          name: "Delete File",
          value: "delete",
          description: "Delete a file",
        },
        {
          name: "Check Existence",
          value: "exists",
          description: "Check if a file exists",
        },
        {
          name: "Get File Info",
          value: "info",
          description: "Get file metadata (size, dates, etc.)",
        },
      ],
      description: "The file operation to perform",
    },
    {
      displayName: "File Path",
      name: "filePath",
      type: "string",
      default: "",
      required: true,
      description: "Path to the file (absolute or relative)",
      placeholder: "/path/to/file.txt",
    },
    {
      displayName: "Content",
      name: "content",
      type: "string",
      default: "",
      displayOptions: {
        show: {
          operation: ["write", "append"],
        },
      },
      description: "Content to write to the file",
      typeOptions: {
        rows: 5,
      },
    },
    {
      displayName: "Encoding",
      name: "encoding",
      type: "options",
      default: "utf8",
      displayOptions: {
        show: {
          operation: ["read", "write", "append"],
        },
      },
      options: [
        {
          name: "UTF-8",
          value: "utf8",
        },
        {
          name: "ASCII",
          value: "ascii",
        },
        {
          name: "Base64",
          value: "base64",
        },
        {
          name: "Binary",
          value: "binary",
        },
      ],
      description: "File encoding",
    },
    {
      displayName: "Parse JSON",
      name: "parseJson",
      type: "boolean",
      default: false,
      displayOptions: {
        show: {
          operation: ["read"],
        },
      },
      description: "Parse file content as JSON",
    },
    {
      displayName: "Create Directory",
      name: "createDirectory",
      type: "boolean",
      default: true,
      displayOptions: {
        show: {
          operation: ["write", "append"],
        },
      },
      description: "Create parent directories if they don't exist",
    },
  ],

  execute: async function (inputData) {
    const items = inputData.main?.[0] || [];
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

    const operation = await this.getNodeParameter("operation");
    const filePath = await this.getNodeParameter("filePath");
    const encoding = await parameter(this, "encoding", "utf8");

    this.logger.info(`[File] Performing ${operation} operation on: ${filePath}`);

    const results = [];

    for (const item of itemsToProcess) {
      try {
        let result = { ...item.json };

        switch (operation) {
          case "read": {
            const parseJson = await parameter(this, "parseJson", false);
            const content = await fs.readFile(filePath, encoding);

            result.fileContent = parseJson ? JSON.parse(content) : content;
            result.filePath = filePath;
            result.encoding = encoding;

            this.logger.info(`[File] Successfully read file: ${filePath}`);
            break;
          }

          case "write": {
            const content = await this.getNodeParameter("content");
            const createDirectory = await parameter(this, "createDirectory", true);

            if (createDirectory) {
              const dir = path.dirname(filePath);
              await fs.mkdir(dir, { recursive: true });
            }

            await fs.writeFile(filePath, content, encoding);

            result.success = true;
            result.operation = "write";
            result.filePath = filePath;
            result.bytesWritten = Buffer.byteLength(content, encoding);

            this.logger.info(`[File] Successfully wrote to file: ${filePath}`);
            break;
          }

          case "append": {
            const content = await this.getNodeParameter("content");
            const createDirectory = await parameter(this, "createDirectory", true);

            if (createDirectory) {
              const dir = path.dirname(filePath);
              await fs.mkdir(dir, { recursive: true });
            }

            await fs.appendFile(filePath, content, encoding);

            result.success = true;
            result.operation = "append";
            result.filePath = filePath;
            result.bytesAppended = Buffer.byteLength(content, encoding);

            this.logger.info(`[File] Successfully appended to file: ${filePath}`);
            break;
          }

          case "delete": {
            await fs.unlink(filePath);

            result.success = true;
            result.operation = "delete";
            result.filePath = filePath;

            this.logger.info(`[File] Successfully deleted file: ${filePath}`);
            break;
          }

          case "exists": {
            try {
              await fs.access(filePath);
              result.exists = true;
            } catch (error) {
              result.exists = false;
            }

            result.filePath = filePath;

            this.logger.info(`[File] File existence check: ${result.exists}`);
            break;
          }

          case "info": {
            const stats = await fs.stat(filePath);

            result.fileInfo = {
              path: filePath,
              size: stats.size,
              sizeFormatted: this.formatBytes(stats.size),
              isFile: stats.isFile(),
              isDirectory: stats.isDirectory(),
              created: stats.birthtime,
              modified: stats.mtime,
              accessed: stats.atime,
              permissions: stats.mode.toString(8).slice(-3),
            };

            this.logger.info(`[File] Retrieved info for: ${filePath}`);
            break;
          }

          default:
            throw new Error(`Unknown operation: ${operation}`);
        }

        results.push({ json: result });

      } catch (error) {
        this.logger.error(`[File] Error during ${operation}: ${error.message}`);

        results.push({
          json: {
            ...item.json,
            error: true,
            errorMessage: error.message,
            operation,
            filePath,
          },
        });
      }
    }

    return [{ main: results }];
  },

  // Helper method to format bytes
  formatBytes: function(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';

    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];

    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  },
};

module.exports = FileNode;
