const { parameter } = require("@nodedrop/node-sdk");
/**
 * OpenAI Embeddings Node
 * Generates vector embeddings using OpenAI's embedding models
 * Can be connected to Supabase Vector Store for storage
 */

const OpenAIEmbeddingsNode = {
  displayName: "OpenAI Embeddings",
  name: "openai-embeddings",
  group: ["ai", "embeddings"],
  version: 1,
  description: "Generate vector embeddings using OpenAI's embedding models",
  icon: "file:icon.svg",
  color: "#10A37F",
  defaults: {
    name: "OpenAI Embeddings",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "apiKey",
      displayName: "OpenAI API",
      required: true,
    },
  ],

  properties: [
    {
      displayName: "OpenAI API",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select OpenAI API credentials",
      placeholder: "Select OpenAI credentials...",
      allowedTypes: ["apiKey"],
    },
    {
      displayName: "Model",
      name: "model",
      type: "options",
      default: "text-embedding-3-small",
      required: true,
      options: [
        {
          name: "text-embedding-3-small",
          value: "text-embedding-3-small",
          description: "Most capable embedding model (1536 dimensions, $0.02/1M tokens)",
        },
        {
          name: "text-embedding-3-large",
          value: "text-embedding-3-large",
          description: "Larger embedding model (3072 dimensions, $0.13/1M tokens)",
        },
        {
          name: "text-embedding-ada-002",
          value: "text-embedding-ada-002",
          description: "Legacy embedding model (1536 dimensions, $0.10/1M tokens)",
        },
      ],
      description: "OpenAI embedding model to use",
    },
    {
      displayName: "Input Type",
      name: "inputType",
      type: "options",
      default: "text",
      required: true,
      options: [
        {
          name: "Single Text",
          value: "text",
          description: "Embed a single text string",
        },
        {
          name: "Text Array",
          value: "array",
          description: "Embed multiple text strings",
        },
        {
          name: "Documents (with metadata)",
          value: "documents",
          description: "Embed documents with content and metadata",
        },
      ],
      description: "Type of input to embed",
    },
    {
      displayName: "Text",
      name: "text",
      type: "string",
      displayOptions: {
        show: {
          inputType: ["text"],
        },
      },
      default: "",
      required: true,
      description: "Text to generate embeddings for",
      placeholder: "Enter text to embed...",
      typeOptions: {
        rows: 4,
      },
    },
    {
      displayName: "Text Array",
      name: "textArray",
      type: "json",
      displayOptions: {
        show: {
          inputType: ["array"],
        },
      },
      default: "[]",
      required: true,
      description: "Array of text strings to embed",
      placeholder: '["text 1", "text 2", "text 3"]',
      typeOptions: {
        rows: 5,
      },
    },
    {
      displayName: "Documents",
      name: "documents",
      type: "json",
      displayOptions: {
        show: {
          inputType: ["documents"],
        },
      },
      default: "[]",
      required: true,
      description: "Array of documents with content and metadata",
      placeholder: '[{"content": "text", "metadata": {"key": "value"}}]',
      typeOptions: {
        rows: 8,
      },
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      placeholder: "Add Option",
      default: {},
      options: [
        {
          displayName: "Auto Chunk Large Text",
          name: "autoChunk",
          type: "boolean",
          default: true,
          description: "Automatically split large text into chunks to avoid token limits (8191 tokens max)",
        },
        {
          displayName: "Chunk Size",
          name: "chunkSize",
          type: "number",
          default: 1000,
          description: "Maximum characters per chunk (when auto-chunking is enabled)",
          placeholder: "1000",
          typeOptions: {
            minValue: 100,
            maxValue: 8000,
          },
        },
        {
          displayName: "Chunk Overlap",
          name: "chunkOverlap",
          type: "number",
          default: 200,
          description: "Number of characters to overlap between chunks",
          placeholder: "200",
          typeOptions: {
            minValue: 0,
            maxValue: 1000,
          },
        },
        {
          displayName: "Dimensions",
          name: "dimensions",
          type: "number",
          default: 0,
          description: "Number of dimensions for the embedding (0 = model default). Only supported by text-embedding-3 models.",
          placeholder: "1536",
          typeOptions: {
            minValue: 0,
            maxValue: 3072,
          },
        },
        {
          displayName: "Encoding Format",
          name: "encodingFormat",
          type: "options",
          default: "float",
          options: [
            {
              name: "Float",
              value: "float",
              description: "Standard floating point format",
            },
            {
              name: "Base64",
              value: "base64",
              description: "Base64 encoded format (more compact)",
            },
          ],
          description: "Format for the embedding vectors",
        },
        {
          displayName: "User ID",
          name: "user",
          type: "string",
          default: "",
          description: "Unique identifier for the end-user (for abuse monitoring)",
          placeholder: "user-123",
        },
      ],
    },
  ],

  /**
   * Split text into chunks
   * @private
   */
  _chunkText(text, chunkSize, overlap) {
    const chunks = [];
    let start = 0;

    while (start < text.length) {
      const end = Math.min(start + chunkSize, text.length);
      chunks.push(text.slice(start, end));

      if (end === text.length) break;
      start = end - overlap;
    }

    return chunks;
  },

  /**
   * Estimate token count (rough approximation: 1 token ≈ 4 characters)
   * @private
   */
  _estimateTokens(text) {
    return Math.ceil(text.length / 4);
  },

  async execute(inputData) {
    const items = inputData.main?.[0] || [];
    const results = [];
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

    // Get OpenAI credentials
    const credentials = await this.getCredentials("apiKey");
    if (!credentials || !credentials.apiKey) {
      throw new Error("OpenAI API key is required. Please configure OpenAI API credentials.");
    }

    const fetch = require("node-fetch");

    for (let i = 0; i < itemsToProcess.length; i++) {
      try {
        const item = itemsToProcess[i];
        const model = this.getNodeParameter("model");
        const inputType = this.getNodeParameter("inputType");
        const options = parameter(this, "options", {});

        // Get chunking options
        const autoChunk = options.autoChunk !== false; // Default true
        const chunkSize = options.chunkSize || 1000;
        const chunkOverlap = options.chunkOverlap || 200;
        const maxTokens = 8191; // OpenAI embedding models limit

        let inputTexts = [];
        let documentsData = null;

        // Check if being called as a service (data passed from another node)
        const isServiceCall = item.json?.text && item.json?.metadata !== undefined;

        if (isServiceCall) {
          // Service mode: Use data from calling node
          this.logger?.info('[OpenAI Embeddings] Running in service mode');
          inputTexts = [item.json.text];
          documentsData = [{
            content: item.json.text,
            metadata: item.json.metadata || {},
          }];
        } else {
          // Normal mode: Use configured parameters
          // Prepare input based on type
          if (inputType === "text") {
            const text = this.getNodeParameter("text");
            if (!text) {
              throw new Error("Text is required");
            }
            inputTexts = [text];
          } else if (inputType === "array") {
          const textArrayStr = this.getNodeParameter("textArray");
          try {
            const textArray = typeof textArrayStr === "string"
              ? JSON.parse(textArrayStr)
              : textArrayStr;

            if (!Array.isArray(textArray)) {
              throw new Error("Text array must be an array");
            }
            if (textArray.length === 0) {
              throw new Error("Text array cannot be empty");
            }
            inputTexts = textArray;
          } catch (e) {
            throw new Error(`Invalid JSON in text array: ${e.message}`);
          }
        } else if (inputType === "documents") {
          const documentsStr = this.getNodeParameter("documents");
          try {
            documentsData = typeof documentsStr === "string"
              ? JSON.parse(documentsStr)
              : documentsStr;

            if (!Array.isArray(documentsData)) {
              documentsData = [documentsData];
            }
            if (documentsData.length === 0) {
              throw new Error("Documents array cannot be empty");
            }

            // Extract content from documents
            inputTexts = documentsData.map(doc => {
              if (typeof doc === "string") {
                return doc;
              }
              if (doc.content) {
                return doc.content;
              }
              throw new Error("Each document must have a 'content' field");
            });
          } catch (e) {
            throw new Error(`Invalid JSON in documents: ${e.message}`);
          }
          }
        }

        // Check if any text exceeds token limit and chunk if needed
        let processedTexts = [];
        let chunkMetadata = []; // Track which chunks belong to which original text

        if (autoChunk) {
          for (let textIdx = 0; textIdx < inputTexts.length; textIdx++) {
            const text = inputTexts[textIdx];
            const estimatedTokens = this._estimateTokens(text);

            if (estimatedTokens > maxTokens) {
              // Text is too large, chunk it
              const chunks = this._chunkText(text, chunkSize, chunkOverlap);
              this.logger.info(`[OpenAI Embeddings] Text ${textIdx + 1} exceeds token limit (${estimatedTokens} tokens), split into ${chunks.length} chunks`);

              for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
                processedTexts.push(chunks[chunkIdx]);
                chunkMetadata.push({
                  originalIndex: textIdx,
                  chunkIndex: chunkIdx,
                  totalChunks: chunks.length,
                  isChunked: true,
                });
              }
            } else {
              // Text is within limits
              processedTexts.push(text);
              chunkMetadata.push({
                originalIndex: textIdx,
                chunkIndex: 0,
                totalChunks: 1,
                isChunked: false,
              });
            }
          }
        } else {
          // No chunking, use texts as-is
          processedTexts = inputTexts;
          chunkMetadata = inputTexts.map((_, idx) => ({
            originalIndex: idx,
            chunkIndex: 0,
            totalChunks: 1,
            isChunked: false,
          }));
        }

        // Prepare API request
        const requestBody = {
          model,
          input: processedTexts,
        };

        // Add optional parameters
        if (options.dimensions && options.dimensions > 0) {
          if (model.startsWith("text-embedding-3")) {
            requestBody.dimensions = options.dimensions;
          } else {
            this.logger.warn(`[OpenAI Embeddings] Dimensions parameter is only supported by text-embedding-3 models`);
          }
        }

        if (options.encodingFormat) {
          requestBody.encoding_format = options.encodingFormat;
        }

        if (options.user) {
          requestBody.user = options.user;
        }

        // Prepare headers
        const headers = {
          "Authorization": `Bearer ${credentials.apiKey}`,
          "Content-Type": "application/json",
        };

        this.logger.info(`[OpenAI Embeddings] Generating embeddings for ${processedTexts.length} text(s) (${inputTexts.length} original)`);

        // Make API request
        const response = await fetch("https://api.openai.com/v1/embeddings", {
          method: "POST",
          headers,
          body: JSON.stringify(requestBody),
        });

        const responseData = await response.json();

        if (!response.ok) {
          throw new Error(
            `OpenAI API error (${response.status}): ${responseData.error?.message || JSON.stringify(responseData)}`
          );
        }

        // Process response
        const allEmbeddings = responseData.data.map(item => item.embedding);

        // Group embeddings back to original texts if chunked
        const groupedEmbeddings = [];
        const chunkInfo = [];

        for (let i = 0; i < inputTexts.length; i++) {
          const chunksForThisText = chunkMetadata
            .map((meta, idx) => ({ meta, idx }))
            .filter(item => item.meta.originalIndex === i);

          if (chunksForThisText.length === 1 && !chunksForThisText[0].meta.isChunked) {
            // Not chunked, use embedding directly
            groupedEmbeddings.push(allEmbeddings[chunksForThisText[0].idx]);
            chunkInfo.push(null);
          } else {
            // Was chunked, return all chunk embeddings
            const chunkEmbeddings = chunksForThisText.map(item => allEmbeddings[item.idx]);
            groupedEmbeddings.push(chunkEmbeddings);
            chunkInfo.push({
              chunked: true,
              totalChunks: chunksForThisText.length,
              chunkSize,
              chunkOverlap,
            });
          }
        }

        // Format output based on input type
        let output;
        if (inputType === "text") {
          const embedding = groupedEmbeddings[0];
          const isChunked = Array.isArray(embedding[0]);

          output = {
            success: true,
            embedding: isChunked ? embedding : embedding,
            chunked: isChunked,
            chunkCount: isChunked ? embedding.length : 1,
            model,
            dimensions: isChunked ? embedding[0].length : embedding.length,
            usage: responseData.usage,
          };

          if (isChunked) {
            output.note = "Text was split into chunks due to token limit. Each chunk has its own embedding.";
          }
        } else if (inputType === "array") {
          output = {
            success: true,
            embeddings: groupedEmbeddings,
            count: groupedEmbeddings.length,
            model,
            dimensions: Array.isArray(groupedEmbeddings[0][0]) ? groupedEmbeddings[0][0].length : groupedEmbeddings[0].length,
            usage: responseData.usage,
            chunkInfo,
          };
        } else if (inputType === "documents") {
          // Format for Supabase Vector Store
          const formattedDocuments = [];

          for (let i = 0; i < documentsData.length; i++) {
            const doc = documentsData[i];
            const embedding = groupedEmbeddings[i];
            const isChunked = Array.isArray(embedding[0]);

            if (isChunked) {
              // Document was chunked, create multiple documents
              const originalContent = typeof doc === "string" ? doc : doc.content;
              const chunks = this._chunkText(originalContent, chunkSize, chunkOverlap);

              for (let chunkIdx = 0; chunkIdx < embedding.length; chunkIdx++) {
                formattedDocuments.push({
                  content: chunks[chunkIdx],
                  embedding: embedding[chunkIdx],
                  metadata: {
                    ...(typeof doc === "object" && doc.metadata ? doc.metadata : {}),
                    chunkIndex: chunkIdx,
                    totalChunks: embedding.length,
                    isChunk: true,
                    originalDocumentIndex: i,
                  },
                });
              }
            } else {
              // Document was not chunked
              formattedDocuments.push({
                content: typeof doc === "string" ? doc : doc.content,
                embedding: embedding,
                metadata: typeof doc === "object" && doc.metadata ? doc.metadata : {},
              });
            }
          }

          output = {
            success: true,
            documents: formattedDocuments,
            count: formattedDocuments.length,
            originalCount: documentsData.length,
            model,
            dimensions: formattedDocuments[0].embedding.length,
            usage: responseData.usage,
          };

          if (formattedDocuments.length > documentsData.length) {
            output.note = `Some documents were split into chunks. Original: ${documentsData.length}, After chunking: ${formattedDocuments.length}`;
          }
        }

        results.push({ json: output });

        this.logger.info(`[OpenAI Embeddings] Successfully generated embeddings (${allEmbeddings.length} total, ${inputTexts.length} original)`);

      } catch (error) {
        this.logger.error(`[OpenAI Embeddings] Error: ${error.message}`);

        const continueOnFail = this.settings?.continueOnFail ?? false;
        if (continueOnFail) {
          results.push({
            json: {
              success: false,
              error: error.message,
            },
          });
        } else {
          throw error;
        }
      }
    }

    return [{ main: results }];
  },
};

module.exports = OpenAIEmbeddingsNode;
