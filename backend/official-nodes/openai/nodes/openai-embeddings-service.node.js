/**
 * OpenAI Embeddings Service Node
 *
 * Service node for generating embeddings (no visual inputs/outputs)
 * Used by other nodes like Supabase Vector Store to auto-generate embeddings
 */

const OpenAIEmbeddingsService = {
  category: "service",
  displayName: "OpenAI Embeddings Service",
  name: "openaiEmbeddingsService",
  group: ["ai", "embeddings", "service"],
  version: 1,
  description: "Generate vector embeddings using OpenAI (service node)",
  icon: "file:icon.svg",
  color: "#10A37F",
  defaults: {
    name: "OpenAI Embeddings Service",
  },
  inputs: [],
  outputs: ["embeddingsService"], // Service output for connecting to other nodes (e.g., Vector Store)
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
          description: "Most capable embedding model (1536 dimensions)",
        },
        {
          name: "text-embedding-3-large",
          value: "text-embedding-3-large",
          description: "Larger embedding model (3072 dimensions)",
        },
        {
          name: "text-embedding-ada-002",
          value: "text-embedding-ada-002",
          description: "Legacy embedding model (1536 dimensions)",
        },
      ],
      description: "OpenAI embedding model to use",
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      placeholder: "Add Option",
      default: {},
      options: [
        {
          displayName: "Auto Chunk",
          name: "autoChunk",
          type: "boolean",
          default: true,
          description: "Automatically split large text into chunks",
        },
        {
          displayName: "Chunk Size",
          name: "chunkSize",
          type: "number",
          default: 1000,
          description: "Maximum characters per chunk",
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
          description: "Overlap between chunks",
          typeOptions: {
            minValue: 0,
            maxValue: 1000,
          },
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
   * Estimate token count
   * @private
   */
  _estimateTokens(text) {
    return Math.ceil(text.length / 4);
  },

  /**
   * Execute the embeddings service
   * Called by other nodes (like Supabase Vector Store)
   */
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
        const model = await this.getNodeParameter("model");
        const options = (await this.getNodeParameter("options")) || {};

        // Get chunking options
        const autoChunk = options.autoChunk !== false;
        const chunkSize = options.chunkSize || 1000;
        const chunkOverlap = options.chunkOverlap || 200;
        const maxTokens = 100; // TESTING: Lowered from 8191 to force chunking

        // Extract text and metadata from input
        const text = item.json?.text;
        const metadata = item.json?.metadata || {};

        if (!text) {
          throw new Error("Text is required in input data (json.text)");
        }

        this.logger?.info('[OpenAI Embeddings Service] Processing text', {
          textLength: text.length,
          hasMetadata: Object.keys(metadata).length > 0,
        });

        // Check if text needs chunking
        const estimatedTokens = this._estimateTokens(text);
        let textsToEmbed = [text];
        let chunks = null;
        let wasChunked = false;

        if (autoChunk && estimatedTokens > maxTokens) {
          chunks = this._chunkText(text, chunkSize, chunkOverlap);
          textsToEmbed = chunks;
          wasChunked = true;
          this.logger?.info('[OpenAI Embeddings Service] Text chunked', {
            originalTokens: estimatedTokens,
            chunkCount: chunks.length,
          });
        }

        // Prepare API request
        const requestBody = {
          model,
          input: textsToEmbed,
        };

        const headers = {
          "Authorization": `Bearer ${credentials.apiKey}`,
          "Content-Type": "application/json",
        };

        this.logger?.info('[OpenAI Embeddings Service] Generating embeddings', {
          model,
          textCount: textsToEmbed.length,
          chunked: wasChunked,
        });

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

        // Process embeddings
        const embeddings = responseData.data.map(item => item.embedding);

        // Format output
        let output;
        if (wasChunked) {
          // Return documents format for chunked text
          output = {
            success: true,
            documents: chunks.map((chunk, idx) => ({
              content: chunk,
              embedding: embeddings[idx],
              metadata: {
                ...metadata,
                chunkIndex: idx,
                totalChunks: chunks.length,
                isChunk: true,
              },
            })),
            count: chunks.length,
            originalCount: 1,
            model,
            dimensions: embeddings[0].length,
            usage: responseData.usage,
            chunked: true,
          };
        } else {
          // Return single embedding
          output = {
            success: true,
            embedding: embeddings[0],
            model,
            dimensions: embeddings[0].length,
            usage: responseData.usage,
            chunked: false,
            chunkCount: 1,
          };
        }

        results.push({ json: output });

        this.logger?.info('[OpenAI Embeddings Service] Successfully generated embeddings', {
          count: embeddings.length,
          dimensions: embeddings[0].length,
        });

      } catch (error) {
        this.logger?.error('[OpenAI Embeddings Service] Error', {
          error: error.message,
        });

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

module.exports = OpenAIEmbeddingsService;
