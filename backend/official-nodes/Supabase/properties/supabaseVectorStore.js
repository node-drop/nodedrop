module.exports = {
  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Supabase credentials (Service Role or API Key)",
      placeholder: "Select credentials...",
      allowedTypes: ["supabase", "supabaseApi"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      default: "insertWithEmbeddings",
      required: true,
      options: [
        {
          name: "Insert with Auto-Embeddings",
          value: "insertWithEmbeddings",
          description: "Insert documents and auto-generate embeddings (requires Embeddings Service connection)",
        },
        {
          name: "Insert Documents",
          value: "insert",
          description: "Insert documents with pre-generated embeddings",
        },
        {
          name: "Similarity Search",
          value: "search",
          description: "Search for similar vectors",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete documents by ID or metadata",
        },
        {
          name: "Get Document",
          value: "get",
          description: "Retrieve a document by ID",
        },
        {
          name: "Update Document",
          value: "update",
          description: "Update document content or metadata",
        },
      ],
      description: "The operation to perform",
    },

    // ============================================
    // TABLE CONFIGURATION
    // ============================================
    {
      displayName: "Table Name",
      name: "tableName",
      type: "string",
      default: "documents",
      required: true,
      description: "Name of the table storing vectors",
      placeholder: "documents",
    },
    {
      displayName: "Content Column",
      name: "contentColumn",
      type: "string",
      default: "content",
      required: true,
      description: "Column name for document content/text",
      placeholder: "content",
    },
    {
      displayName: "Embedding Column",
      name: "embeddingColumn",
      type: "string",
      default: "embedding",
      required: true,
      description: "Column name for vector embeddings",
      placeholder: "embedding",
    },
    {
      displayName: "Metadata Column",
      name: "metadataColumn",
      type: "string",
      default: "metadata",
      required: true,
      description: "Column name for metadata (JSONB)",
      placeholder: "metadata",
    },

    // ============================================
    // INSERT WITH AUTO-EMBEDDINGS OPERATION
    // ============================================
    {
      displayName: "Text Content",
      name: "textContent",
      type: "string",
      displayOptions: {
        show: {
          operation: ["insertWithEmbeddings"],
        },
      },
      default: "",
      required: true,
      description: "Text content to generate embeddings for and store",
      placeholder: "Enter text content or use {{json.content}}",
      typeOptions: {
        rows: 10,
      },
    },
    {
      displayName: "Metadata",
      name: "insertMetadata",
      type: "json",
      displayOptions: {
        show: {
          operation: ["insertWithEmbeddings"],
        },
      },
      default: "{}",
      description: "Optional metadata to store with the document",
      placeholder: '{"title": "My Document", "category": "research"}',
      typeOptions: {
        rows: 3,
      },
    },

    // ============================================
    // INSERT OPERATION (with pre-generated embeddings)
    // ============================================
    {
      displayName: "Documents",
      name: "documents",
      type: "string",
      displayOptions: {
        show: {
          operation: ["insert"],
        },
      },
      default: "",
      required: true,
      description: "Array of documents to insert with pre-generated embeddings",
      placeholder: '[{"content": "text", "embedding": [0.1, 0.2, ...], "metadata": {...}}]',
      typeOptions: {
        rows: 10,
      },
    },

    // ============================================
    // SEARCH OPERATION
    // ============================================
    {
      displayName: "Query Embedding",
      name: "queryEmbedding",
      type: "json",
      displayOptions: {
        show: {
          operation: ["search"],
        },
      },
      default: "[]",
      required: true,
      description: "Vector embedding to search for (array of numbers)",
      placeholder: "[0.1, 0.2, 0.3, ...]",
      typeOptions: {
        rows: 3,
      },
    },
    {
      displayName: "Similarity Function",
      name: "similarityFunction",
      type: "options",
      displayOptions: {
        show: {
          operation: ["search"],
        },
      },
      default: "cosine",
      options: [
        {
          name: "Cosine Similarity",
          value: "cosine",
          description: "1 - cosine distance (best for normalized vectors)",
        },
        {
          name: "L2 Distance",
          value: "l2",
          description: "Euclidean distance (good for general use)",
        },
        {
          name: "Inner Product",
          value: "inner",
          description: "Negative inner product (for pre-normalized vectors)",
        },
      ],
      description: "Similarity/distance function to use",
    },
    {
      displayName: "Top K",
      name: "topK",
      type: "number",
      displayOptions: {
        show: {
          operation: ["search"],
        },
      },
      default: 5,
      description: "Number of most similar results to return",
    },
    {
      displayName: "Similarity Threshold",
      name: "similarityThreshold",
      type: "number",
      displayOptions: {
        show: {
          operation: ["search"],
        },
      },
      default: 0,
      description: "Minimum similarity score (0-1, only for cosine)",
      typeOptions: {
        minValue: 0,
        maxValue: 1,
        numberPrecision: 2,
      },
    },

    // ============================================
    // METADATA FILTER (for search and delete)
    // ============================================
    {
      displayName: "Metadata Filter",
      name: "metadataFilter",
      type: "json",
      displayOptions: {
        show: {
          operation: ["search", "delete"],
        },
      },
      default: "{}",
      description: "Filter results by metadata (JSONB query)",
      placeholder: '{"category": "docs", "language": "en"}',
      typeOptions: {
        rows: 3,
      },
    },

    // ============================================
    // GET OPERATION
    // ============================================
    {
      displayName: "Document ID",
      name: "documentId",
      type: "string",
      displayOptions: {
        show: {
          operation: ["get", "delete"],
        },
      },
      default: "",
      description: "ID of the document to retrieve/delete",
      placeholder: "123",
    },

    // ============================================
    // UPDATE OPERATION
    // ============================================
    {
      displayName: "Document ID",
      name: "updateDocumentId",
      type: "string",
      displayOptions: {
        show: {
          operation: ["update"],
        },
      },
      default: "",
      required: true,
      description: "ID of the document to update",
      placeholder: "123",
    },
    {
      displayName: "Update Fields",
      name: "updateFields",
      type: "collection",
      placeholder: "Add Field",
      default: {},
      displayOptions: {
        show: {
          operation: ["update"],
        },
      },
      options: [
        {
          displayName: "Content",
          name: "content",
          type: "string",
          default: "",
          description: "New content for the document",
          typeOptions: {
            rows: 3,
          },
        },
        {
          displayName: "Embedding",
          name: "embedding",
          type: "json",
          default: "[]",
          description: "New embedding vector",
          placeholder: "[0.1, 0.2, 0.3, ...]",
        },
        {
          displayName: "Metadata",
          name: "metadata",
          type: "json",
          default: "{}",
          description: "New metadata (will merge with existing)",
          placeholder: '{"key": "value"}',
        },
      ],
      description: "Fields to update",
    },

    // ============================================
    // ADDITIONAL OPTIONS
    // ============================================
    {
      displayName: "Additional Options",
      name: "additionalOptions",
      type: "collection",
      placeholder: "Add Option",
      default: {},
      options: [
        {
          displayName: "Return Embeddings",
          name: "returnEmbeddings",
          type: "boolean",
          default: false,
          description: "Include embeddings in the results (can be large)",
        },
        {
          displayName: "ID Column",
          name: "idColumn",
          type: "string",
          default: "id",
          description: "Name of the ID column",
          placeholder: "id",
        },
        {
          displayName: "Select Columns",
          name: "selectColumns",
          type: "string",
          default: "",
          description: "Additional columns to select (comma-separated)",
          placeholder: "created_at,updated_at",
        },
      ],
      description: "Additional options for the operation",
    },
  ],
};
