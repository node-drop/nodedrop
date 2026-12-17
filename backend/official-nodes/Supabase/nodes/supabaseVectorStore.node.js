/**
 * Supabase Vector Store Node - Vector embeddings and similarity search
 * Supports: Insert vectors, similarity search, metadata filtering
 */
const { parameter } = require("@nodedrop/node-sdk");

const SupabaseVectorStoreNode = {
  displayName: "Supabase Vector Store",
  name: "supabaseVectorStore",
  group: ["ai"],
  version: 1,
  description: "Store and search vector embeddings in Supabase with pgvector",
  icon: "file:icon.svg",
  color: "#3ECF8E",
  defaults: {
    name: "Supabase Vector Store",
  },
  inputs: ["main", "embeddingsService"],
  outputs: ["main"],
  inputsConfig: {
    main: { position: "left" },
    embeddingsService: {
      position: "bottom",
      displayName: "Embeddings Service",
      required: false,
      description: "Optional: Connect OpenAI Embeddings node to auto-generate embeddings"
    },
  },
  credentials: [
    {
      name: "supabase",
      required: false,
    },
    {
      name: "supabaseApi",
      required: false,
    },
  ],
  ...require("../properties/supabaseVectorStore"),
  ...require("../operations/embeddings"),

  execute: async function (inputData) {
    const items = inputData.main?.[0] || [];
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];
    const results = [];

    // Get credentials (try both types)
    let host, apiKey;
    try {
      let credentials;

      // Try supabaseApi first (new API key credentials)
      try {
        credentials = await this.getCredentials("supabaseApi");
        if (credentials && credentials.host) {
          host = credentials.host.replace(/\/$/, "");
          apiKey = credentials.apiKey;
        }
      } catch (e) {
        // If supabaseApi fails, try legacy supabase credentials
        credentials = await this.getCredentials("supabase");
        if (credentials && credentials.host) {
          host = credentials.host.replace(/\/$/, "");
          apiKey = credentials.serviceRole;
        }
      }

      if (!host || !apiKey) {
        throw new Error("Supabase credentials are required. Please select credentials in the Authentication field.");
      }
    } catch (error) {
      throw new Error(`Failed to get credentials: ${error.message}`);
    }

    const operation = await this.getNodeParameter("operation");
    const tableName = await this.getNodeParameter("tableName");
    const contentColumn = await this.getNodeParameter("contentColumn");
    const embeddingColumn = await this.getNodeParameter("embeddingColumn");
    const metadataColumn = await this.getNodeParameter("metadataColumn");
    const additionalOptions = await parameter(this, "additionalOptions", {});
    const idColumn = additionalOptions.idColumn || "id";

    const fetch = require("node-fetch");

    for (let i = 0; i < itemsToProcess.length; i++) {
      const item = itemsToProcess[i];
      let serviceMetadata = null; // Track service usage

      try {
        let url = `${host}/rest/v1/${tableName}`;
        let method = "GET";
        let body = null;
        const headers = {
          "apikey": apiKey,
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Prefer": "return=representation",
        };

        switch (operation) {
          case "insertWithEmbeddings": {
            method = "POST";
            const textContent = await this.getNodeParameter("textContent", i);
            const insertMetadataStr = await parameter(this, "insertMetadata", "{}");

            if (!textContent) {
              throw new Error("Text content is required for insertWithEmbeddings operation");
            }

            let insertMetadata;
            try {
              insertMetadata = typeof insertMetadataStr === "string"
                ? JSON.parse(insertMetadataStr)
                : insertMetadataStr;
            } catch (e) {
              throw new Error(`Invalid JSON in metadata: ${e.message}`);
            }

            this.logger?.info('[Supabase Vector Store] Generating embeddings for text', {
              textLength: textContent.length,
            });

            // Generate embeddings using connected service
            const embeddingsService = await this._getEmbeddingsService();
            const serviceName = embeddingsService?.identifier || embeddingsService?.name || 'Unknown Service';

            serviceMetadata = {
              serviceCalled: serviceName,
              serviceType: 'embeddings',
              textLength: textContent.length,
              timestamp: new Date().toISOString(),
            };

            const embeddingsResult = await this._generateEmbeddings(textContent, insertMetadata);

            // Add embeddings details to service metadata
            if (serviceMetadata) {
              serviceMetadata.embeddingsGenerated = embeddingsResult.chunked ? embeddingsResult.count : 1;
              serviceMetadata.chunked = embeddingsResult.chunked || false;
              serviceMetadata.model = embeddingsResult.model;
              serviceMetadata.dimensions = embeddingsResult.dimensions;
            }

            // Handle the embeddings result
            let documents;
            if (embeddingsResult.documents) {
              // Documents format (with chunks)
              documents = embeddingsResult.documents;
            } else if (embeddingsResult.embedding) {
              // Single embedding format
              const embedding = embeddingsResult.embedding;
              const isChunked = Array.isArray(embedding[0]);

              if (isChunked) {
                // Multiple chunks
                documents = embedding.map((emb, idx) => ({
                  content: embeddingsResult.chunks?.[idx] || textContent,
                  embedding: emb,
                  metadata: {
                    ...insertMetadata,
                    chunkIndex: idx,
                    totalChunks: embedding.length,
                    isChunk: true,
                  },
                }));
              } else {
                // Single document
                documents = [{
                  content: textContent,
                  embedding: embedding,
                  metadata: insertMetadata,
                }];
              }
            } else {
              throw new Error("Invalid embeddings result format");
            }

            // Format documents for insertion
            const formattedDocs = documents.map(doc => {
              const record = {};
              record[contentColumn] = doc.content;
              record[embeddingColumn] = doc.embedding;
              record[metadataColumn] = doc.metadata || {};
              return record;
            });

            body = JSON.stringify(formattedDocs);

            this.logger?.info(`[Supabase Vector Store] Inserting ${formattedDocs.length} documents with embeddings`);
            break;
          }

          case "insert": {
            method = "POST";
            const documentsStr = await this.getNodeParameter("documents", i);

            let documents;
            try {
              documents = typeof documentsStr === "string"
                ? JSON.parse(documentsStr)
                : documentsStr;
            } catch (e) {
              throw new Error(`Invalid JSON in documents: ${e.message}`);
            }

            if (!Array.isArray(documents)) {
              documents = [documents];
            }

            // Format documents for insertion
            const formattedDocs = documents.map(doc => {
              const record = {};

              if (doc.content) {
                record[contentColumn] = doc.content;
              }
              if (doc.embedding) {
                record[embeddingColumn] = Array.isArray(doc.embedding)
                  ? doc.embedding
                  : JSON.parse(doc.embedding);
              }
              if (doc.metadata) {
                record[metadataColumn] = typeof doc.metadata === "string"
                  ? JSON.parse(doc.metadata)
                  : doc.metadata;
              }

              // Include any additional fields
              Object.keys(doc).forEach(key => {
                if (!["content", "embedding", "metadata"].includes(key)) {
                  record[key] = doc[key];
                }
              });

              return record;
            });

            body = JSON.stringify(formattedDocs);

            this.logger.info(`[Supabase Vector] Inserting ${formattedDocs.length} documents`);
            break;
          }

          case "search": {
            const queryEmbeddingStr = await this.getNodeParameter("queryEmbedding", i);
            const similarityFunction = await this.getNodeParameter("similarityFunction");
            const topK = await this.getNodeParameter("topK");
            const similarityThreshold = await this.getNodeParameter("similarityThreshold", 0);
            const metadataFilterStr = await parameter(this, "metadataFilter", "{}");

            let queryEmbedding;
            try {
              queryEmbedding = typeof queryEmbeddingStr === "string"
                ? JSON.parse(queryEmbeddingStr)
                : queryEmbeddingStr;
            } catch (e) {
              throw new Error(`Invalid JSON in query embedding: ${e.message}`);
            }

            let metadataFilter;
            try {
              metadataFilter = typeof metadataFilterStr === "string"
                ? JSON.parse(metadataFilterStr)
                : metadataFilterStr;
            } catch (e) {
              throw new Error(`Invalid JSON in metadata filter: ${e.message}`);
            }

            // Build RPC function call for vector search
            const functionName = this.getSimilarityFunctionName(similarityFunction);

            // Use RPC endpoint for vector similarity search
            url = `${host}/rest/v1/rpc/${functionName}`;
            method = "POST";

            const rpcParams = {
              query_embedding: queryEmbedding,
              match_count: topK,
              filter: Object.keys(metadataFilter).length > 0 ? metadataFilter : null,
            };

            if (similarityFunction === "cosine" && similarityThreshold > 0) {
              rpcParams.match_threshold = similarityThreshold;
            }

            body = JSON.stringify(rpcParams);

            this.logger.info(`[Supabase Vector] Searching with ${similarityFunction} similarity, top ${topK}`);
            break;
          }

          case "get": {
            const documentId = await this.getNodeParameter("documentId");

            let selectCols = [idColumn, contentColumn, metadataColumn];

            if (additionalOptions.returnEmbeddings) {
              selectCols.push(embeddingColumn);
            }
            if (additionalOptions.selectColumns) {
              selectCols.push(...additionalOptions.selectColumns.split(",").map(c => c.trim()));
            }

            url += `?${idColumn}=eq.${documentId}&select=${selectCols.join(",")}`;

            this.logger.info(`[Supabase Vector] Getting document ${documentId}`);
            break;
          }

          case "update": {
            method = "PATCH";
            const updateDocumentId = await this.getNodeParameter("updateDocumentId");
            const updateFields = await parameter(this, "updateFields", {});

            const updateData = {};

            if (updateFields.content) {
              updateData[contentColumn] = updateFields.content;
            }
            if (updateFields.embedding) {
              const embedding = typeof updateFields.embedding === "string"
                ? JSON.parse(updateFields.embedding)
                : updateFields.embedding;
              updateData[embeddingColumn] = embedding;
            }
            if (updateFields.metadata) {
              const metadata = typeof updateFields.metadata === "string"
                ? JSON.parse(updateFields.metadata)
                : updateFields.metadata;
              updateData[metadataColumn] = metadata;
            }

            if (Object.keys(updateData).length === 0) {
              throw new Error("No fields provided for update");
            }

            body = JSON.stringify(updateData);
            url += `?${idColumn}=eq.${updateDocumentId}`;

            this.logger.info(`[Supabase Vector] Updating document ${updateDocumentId}`);
            break;
          }

          case "delete": {
            method = "DELETE";
            const documentId = await parameter(this, "documentId", "");
            const metadataFilterStr = await parameter(this, "metadataFilter", "{}");

            let metadataFilter;
            try {
              metadataFilter = typeof metadataFilterStr === "string"
                ? JSON.parse(metadataFilterStr)
                : metadataFilterStr;
            } catch (e) {
              throw new Error(`Invalid JSON in metadata filter: ${e.message}`);
            }

            if (documentId) {
              url += `?${idColumn}=eq.${documentId}`;
            } else if (Object.keys(metadataFilter).length > 0) {
              // Delete by metadata filter
              const filterQuery = Object.entries(metadataFilter)
                .map(([key, value]) => `${metadataColumn}->>${key}=eq.${value}`)
                .join("&");
              url += `?${filterQuery}`;
            } else {
              throw new Error("Either Document ID or Metadata Filter is required for delete");
            }

            this.logger.info(`[Supabase Vector] Deleting documents`);
            break;
          }
        }

        // Execute request
        this.logger.info(`[Supabase Vector] ${method} ${url}`);

        const apiStartTime = Date.now();
        const apiInput = {
          method,
          url: url.replace(apiKey, '***'), // Hide API key in logs
          body: body ? JSON.parse(body) : null,
        };

        try {
          const response = await fetch(url, {
            method,
            headers,
            body,
          });

          const responseText = await response.text();
          let responseData;

          try {
            responseData = responseText ? JSON.parse(responseText) : null;
          } catch (e) {
            responseData = responseText;
          }

          const apiDuration = Date.now() - apiStartTime;

          if (!response.ok) {
            const error = `Supabase API error (${response.status})`;

            // Log API call failure
            this.logCall(`Supabase ${operation}`, apiInput, responseData, apiDuration, {
              statusCode: response.status,
              error,
              type: 'api-call'
            });

            throw new Error(`${error}: ${JSON.stringify(responseData)}`);
          }

          // Log successful API call
          this.logCall(`Supabase ${operation}`, apiInput, responseData, apiDuration, {
            statusCode: response.status,
            type: 'api-call'
          });

          const result = {
            success: true,
            operation,
            data: responseData,
            statusCode: response.status,
          };

          // Add service metadata if service was called
          if (serviceMetadata) {
            result.serviceUsed = serviceMetadata;
          }

          results.push({ json: result });

        } catch (fetchError) {
          const apiDuration = Date.now() - apiStartTime;

          // Log API call error
          this.logCall(`Supabase ${operation}`, apiInput, null, apiDuration, {
            error: fetchError.message,
            type: 'api-call'
          });

          throw fetchError;
        }

      } catch (error) {
        this.logger.error(`[Supabase Vector] Error: ${error.message}`);

        const continueOnFail = this.settings?.continueOnFail ?? false;
        if (continueOnFail) {
          results.push({
            json: {
              error: true,
              errorMessage: error.message,
            },
          });
        } else {
          throw error;
        }
      }
    }

    return [{ main: results }];
  },

  /**
   * Helper method to get similarity function name
   */
  getSimilarityFunctionName: function(similarityFunction) {
    switch (similarityFunction) {
      case "cosine":
        return "match_documents"; // or your custom function name
      case "l2":
        return "match_documents_l2";
      case "inner":
        return "match_documents_inner";
      default:
        return "match_documents";
    }
  },
};

module.exports = SupabaseVectorStoreNode;
