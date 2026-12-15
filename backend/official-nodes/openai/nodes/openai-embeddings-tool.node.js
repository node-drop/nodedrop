/**
 * OpenAI Embeddings Tool Node
 *
 * Generates vector embeddings using OpenAI's embedding models for the AI Agent.
 * Connect this node to the AI Agent's 'tools' input to enable embedding generation.
 *
 * Features:
 * - Generate embeddings for text
 * - Automatic chunking for large text
 * - Multiple embedding models
 * - Returns embeddings ready for vector store
 */

const OpenAIEmbeddingsTool = {
  category: 'tool',
  displayName: 'OpenAI Embeddings Tool',
  name: 'openai-embeddings-tool',
  group: ['ai', 'tool', 'embeddings'],
  version: 1,
  description: 'Generate vector embeddings using OpenAI (service node for AI Agent)',
  icon: 'file:icon.svg',
  color: '#10A37F',
  defaults: {
    name: 'OpenAI Embeddings Tool',
  },
  inputs: [],
  outputs: ['tool'],
  properties: [
    {
      displayName: 'OpenAI API',
      name: 'authentication',
      type: 'credential',
      required: true,
      default: '',
      description: 'Select OpenAI API credentials',
      placeholder: 'Select OpenAI credentials...',
      allowedTypes: ['apiKey'],
    },
    {
      displayName: 'Model',
      name: 'model',
      type: 'options',
      default: 'text-embedding-3-small',
      required: true,
      options: [
        {
          name: 'text-embedding-3-small',
          value: 'text-embedding-3-small',
          description: 'Most capable embedding model (1536 dimensions)',
        },
        {
          name: 'text-embedding-3-large',
          value: 'text-embedding-3-large',
          description: 'Larger embedding model (3072 dimensions)',
        },
        {
          name: 'text-embedding-ada-002',
          value: 'text-embedding-ada-002',
          description: 'Legacy embedding model (1536 dimensions)',
        },
      ],
      description: 'OpenAI embedding model to use',
    },
    {
      displayName: 'Options',
      name: 'options',
      type: 'collection',
      placeholder: 'Add Option',
      default: {},
      options: [
        {
          displayName: 'Auto Chunk',
          name: 'autoChunk',
          type: 'boolean',
          default: true,
          description: 'Automatically split large text into chunks',
        },
        {
          displayName: 'Chunk Size',
          name: 'chunkSize',
          type: 'number',
          default: 1000,
          description: 'Maximum characters per chunk',
          typeOptions: {
            minValue: 100,
            maxValue: 8000,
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
   * Get the tool definition for the AI model
   */
  getDefinition() {
    return {
      name: 'generate_embeddings',
      description: 'Generate vector embeddings for text using OpenAI. Use this to convert text into embeddings before storing in a vector database. Automatically handles large text by chunking.',
      parameters: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: 'The text to generate embeddings for',
          },
          metadata: {
            type: 'object',
            description: 'Optional metadata to attach to the embeddings (e.g., {"source": "document", "title": "My Doc"})',
          },
        },
        required: ['text'],
      },
    };
  },

  /**
   * Execute the embeddings tool
   */
  async executeTool(args) {
    try {
      // Validate parameters
      if (!args.text || typeof args.text !== 'string') {
        return {
          success: false,
          error: 'Text parameter is required and must be a string',
        };
      }

      // Get credentials
      const credentials = await this.getCredentials('apiKey');
      if (!credentials || !credentials.apiKey) {
        return {
          success: false,
          error: 'OpenAI API key is required',
        };
      }

      // Get configuration
      const model = await this.getNodeParameter('model');
      const options = (await this.getNodeParameter('options')) || {};
      const autoChunk = options.autoChunk !== false;
      const chunkSize = options.chunkSize || 1000;
      const chunkOverlap = 200;
      const maxTokens = 8191;

      const fetch = require('node-fetch');

      // Check if text needs chunking
      const estimatedTokens = this._estimateTokens(args.text);
      let textsToEmbed = [args.text];
      let wasChunked = false;

      if (autoChunk && estimatedTokens > maxTokens) {
        textsToEmbed = this._chunkText(args.text, chunkSize, chunkOverlap);
        wasChunked = true;
        this.logger?.info('[OpenAI Embeddings Tool] Text chunked', {
          originalTokens: estimatedTokens,
          chunks: textsToEmbed.length,
        });
      }

      // Prepare API request
      const requestBody = {
        model,
        input: textsToEmbed,
      };

      const headers = {
        'Authorization': `Bearer ${credentials.apiKey}`,
        'Content-Type': 'application/json',
      };

      this.logger?.info('[OpenAI Embeddings Tool] Generating embeddings', {
        model,
        textCount: textsToEmbed.length,
        chunked: wasChunked,
      });

      // Make API request
      const response = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
      });

      const responseData = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: `OpenAI API error: ${responseData.error?.message || 'Unknown error'}`,
        };
      }

      // Process embeddings
      const embeddings = responseData.data.map(item => item.embedding);

      // Format result
      const result = {
        embeddings,
        metadata: args.metadata || {},
        model,
        dimensions: embeddings[0].length,
        chunked: wasChunked,
        chunkCount: embeddings.length,
      };

      if (wasChunked) {
        result.chunks = textsToEmbed;
      }

      this.logger?.info('[OpenAI Embeddings Tool] Embeddings generated', {
        count: embeddings.length,
        dimensions: embeddings[0].length,
      });

      return {
        success: true,
        data: result,
      };
    } catch (error) {
      this.logger?.error('[OpenAI Embeddings Tool] Error', {
        error: error.message,
      });

      return {
        success: false,
        error: `Failed to generate embeddings: ${error.message}`,
      };
    }
  },

  /**
   * Execute method (required for node interface)
   */
  execute: async function () {
    throw new Error(
      'OpenAI Embeddings Tool is a service node and should not be executed directly. ' +
        'Connect it to an AI Agent node instead.'
    );
  },
};

module.exports = OpenAIEmbeddingsTool;
