/**
 * Supabase Vector Store Tool Node
 *
 * Store and search vector embeddings in Supabase for the AI Agent.
 * Connect this node to the AI Agent's 'tools' input to enable vector storage and search.
 *
 * Features:
 * - Insert embeddings into Supabase
 * - Search for similar vectors
 * - Metadata filtering
 * - Works with OpenAI Embeddings Tool
 */

const SupabaseVectorStoreTool = {
  category: 'tool',
  displayName: 'Supabase Vector Store Tool',
  name: 'supabase-vector-store-tool',
  group: ['ai', 'tool', 'database'],
  version: 1,
  description: 'Store and search vector embeddings in Supabase (service node for AI Agent)',
  icon: 'file:icon.svg',
  color: '#3ECF8E',
  defaults: {
    name: 'Supabase Vector Store Tool',
  },
  inputs: [],
  outputs: ['tool'],
  properties: [
    {
      displayName: 'Authentication',
      name: 'authentication',
      type: 'credential',
      required: true,
      default: '',
      description: 'Select Supabase credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['supabase', 'supabaseApi'],
    },
    {
      displayName: 'Table Name',
      name: 'tableName',
      type: 'string',
      default: 'documents',
      required: true,
      description: 'Name of the table storing vectors',
      placeholder: 'documents',
    },
    {
      displayName: 'Content Column',
      name: 'contentColumn',
      type: 'string',
      default: 'content',
      required: true,
      description: 'Column name for document content',
      placeholder: 'content',
    },
    {
      displayName: 'Embedding Column',
      name: 'embeddingColumn',
      type: 'string',
      default: 'embedding',
      required: true,
      description: 'Column name for vector embeddings',
      placeholder: 'embedding',
    },
    {
      displayName: 'Metadata Column',
      name: 'metadataColumn',
      type: 'string',
      default: 'metadata',
      required: true,
      description: 'Column name for metadata (JSONB)',
      placeholder: 'metadata',
    },
    {
      displayName: 'Options',
      name: 'options',
      type: 'collection',
      placeholder: 'Add Option',
      default: {},
      options: [
        {
          displayName: 'Search Function',
          name: 'searchFunction',
          type: 'string',
          default: 'match_documents',
          description: 'Name of the RPC function for similarity search',
          placeholder: 'match_documents',
        },
        {
          displayName: 'Default Top K',
          name: 'defaultTopK',
          type: 'number',
          default: 5,
          description: 'Default number of results to return',
          typeOptions: {
            minValue: 1,
            maxValue: 100,
          },
        },
      ],
    },
  ],

  /**
   * Get the tool definition for the AI model
   */
  getDefinition() {
    return {
      name: 'vector_store',
      description: 'Store and search vector embeddings in Supabase. Use "insert" to store embeddings, "search" to find similar documents. Always generate embeddings first using generate_embeddings tool before inserting.',
      parameters: {
        type: 'object',
        properties: {
          operation: {
            type: 'string',
            enum: ['insert', 'search'],
            description: 'Operation to perform: "insert" to store embeddings, "search" to find similar documents',
          },
          content: {
            type: 'string',
            description: 'Text content to store (required for insert operation)',
          },
          embeddings: {
            type: 'array',
            items: {
              type: 'array',
              items: { type: 'number' },
            },
            description: 'Vector embeddings to store or search with (array of numbers)',
          },
          metadata: {
            type: 'object',
            description: 'Optional metadata to store with the document',
          },
          topK: {
            type: 'number',
            description: 'Number of similar results to return (for search, default: 5)',
          },
        },
        required: ['operation', 'embeddings'],
      },
    };
  },

  /**
   * Execute the vector store tool
   */
  async executeTool(args) {
    try {
      // Validate parameters
      if (!args.operation) {
        return {
          success: false,
          error: 'Operation parameter is required (insert or search)',
        };
      }

      if (!['insert', 'search'].includes(args.operation)) {
        return {
          success: false,
          error: 'Operation must be either "insert" or "search"',
        };
      }

      if (!args.embeddings || !Array.isArray(args.embeddings)) {
        return {
          success: false,
          error: 'Embeddings parameter is required and must be an array',
        };
      }

      // Get credentials
      let host, apiKey;
      try {
        let credentials;

        try {
          credentials = await this.getCredentials('supabaseApi');
          if (credentials && credentials.host) {
            host = credentials.host.replace(/\/$/, '');
            apiKey = credentials.apiKey;
          }
        } catch (e) {
          credentials = await this.getCredentials('supabase');
          if (credentials && credentials.host) {
            host = credentials.host.replace(/\/$/, '');
            apiKey = credentials.serviceRole;
          }
        }

        if (!host || !apiKey) {
          return {
            success: false,
            error: 'Supabase credentials are required',
          };
        }
      } catch (error) {
        return {
          success: false,
          error: `Failed to get credentials: ${error.message}`,
        };
      }

      // Get configuration
      const tableName = await this.getNodeParameter('tableName');
      const contentColumn = await this.getNodeParameter('contentColumn');
      const embeddingColumn = await this.getNodeParameter('embeddingColumn');
      const metadataColumn = await this.getNodeParameter('metadataColumn');
      const options = (await this.getNodeParameter('options')) || {};

      const fetch = require('node-fetch');

      if (args.operation === 'insert') {
        // Insert operation
        if (!args.content) {
          return {
            success: false,
            error: 'Content parameter is required for insert operation',
          };
        }

        // Handle multiple embeddings (chunks)
        const embeddings = Array.isArray(args.embeddings[0]) ? args.embeddings : [args.embeddings];
        const contents = args.chunks || [args.content];

        const documents = embeddings.map((embedding, idx) => {
          const doc = {
            [contentColumn]: contents[idx] || args.content,
            [embeddingColumn]: embedding,
            [metadataColumn]: args.metadata || {},
          };

          // Add chunk info if multiple embeddings
          if (embeddings.length > 1) {
            doc[metadataColumn] = {
              ...doc[metadataColumn],
              chunkIndex: idx,
              totalChunks: embeddings.length,
              isChunk: true,
            };
          }

          return doc;
        });

        const url = `${host}/rest/v1/${tableName}`;
        const headers = {
          'apikey': apiKey,
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation',
        };

        this.logger?.info('[Supabase Vector Store Tool] Inserting documents', {
          count: documents.length,
        });

        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(documents),
        });

        const responseData = await response.text();
        let parsedData;
        try {
          parsedData = responseData ? JSON.parse(responseData) : null;
        } catch (e) {
          parsedData = responseData;
        }

        if (!response.ok) {
          return {
            success: false,
            error: `Supabase API error (${response.status}): ${JSON.stringify(parsedData)}`,
          };
        }

        this.logger?.info('[Supabase Vector Store Tool] Documents inserted', {
          count: documents.length,
        });

        return {
          success: true,
          data: {
            inserted: documents.length,
            documents: parsedData,
          },
        };

      } else if (args.operation === 'search') {
        // Search operation
        const searchFunction = options.searchFunction || 'match_documents';
        const topK = args.topK || options.defaultTopK || 5;

        // Use first embedding for search
        const queryEmbedding = Array.isArray(args.embeddings[0]) ? args.embeddings[0] : args.embeddings;

        const url = `${host}/rest/v1/rpc/${searchFunction}`;
        const headers = {
          'apikey': apiKey,
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };

        const rpcParams = {
          query_embedding: queryEmbedding,
          match_count: topK,
          filter: args.metadata || {},
        };

        this.logger?.info('[Supabase Vector Store Tool] Searching', {
          topK,
          hasFilter: Object.keys(rpcParams.filter).length > 0,
        });

        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(rpcParams),
        });

        const responseData = await response.text();
        let parsedData;
        try {
          parsedData = responseData ? JSON.parse(responseData) : null;
        } catch (e) {
          parsedData = responseData;
        }

        if (!response.ok) {
          return {
            success: false,
            error: `Supabase API error (${response.status}): ${JSON.stringify(parsedData)}`,
          };
        }

        this.logger?.info('[Supabase Vector Store Tool] Search completed', {
          results: parsedData?.length || 0,
        });

        return {
          success: true,
          data: {
            results: parsedData,
            count: parsedData?.length || 0,
          },
        };
      }

    } catch (error) {
      this.logger?.error('[Supabase Vector Store Tool] Error', {
        error: error.message,
      });

      return {
        success: false,
        error: `Vector store operation failed: ${error.message}`,
      };
    }
  },

  /**
   * Execute method (required for node interface)
   */
  execute: async function () {
    throw new Error(
      'Supabase Vector Store Tool is a service node and should not be executed directly. ' +
        'Connect it to an AI Agent node instead.'
    );
  },
};

module.exports = SupabaseVectorStoreTool;
