module.exports = {

  /**
   * Get connected embeddings service node
   * @private
   */
  _getEmbeddingsService: async function() {
    const inputData = await this.getInputData?.('embeddingsService');

    if (!inputData || !inputData.embeddingsService) {
      return null;
    }

    const serviceNodes = inputData.embeddingsService;
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      return null;
    }

    const serviceNodeRef = serviceNodes[0];

    if (global.nodeService) {
      try {
        const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);
        const serviceNodeConfig = serviceNodeRef;

        const boundNode = Object.create(nodeDefinition);
        boundNode._serviceNodeId = serviceNodeConfig.nodeId;
        boundNode._executionId = this._executionId;
        boundNode._userId = this.userId;
        boundNode.logger = this.logger;
        boundNode.helpers = this.helpers;
        boundNode.resolveValue = this.resolveValue;
        boundNode.resolvePath = this.resolvePath;
        boundNode.extractJsonData = this.extractJsonData;

        boundNode.getNodeParameter = async (paramName) => {
          return serviceNodeConfig.parameters?.[paramName];
        };

        boundNode.getCredentials = async (credentialType) => {
          let credentialId;
          if (Array.isArray(serviceNodeConfig.credentials)) {
            credentialId = serviceNodeConfig.credentials[0];
          } else {
            credentialId = serviceNodeConfig.credentials?.[credentialType];
          }

          if (!credentialId) {
            throw new Error(`No credential of type '${credentialType}' available`);
          }

          if (!global.credentialService) {
            throw new Error('Credential service not available');
          }

          const userId = this._userId || this.userId || 'unknown';
          return await global.credentialService.getCredentialForExecution(credentialId, userId);
        };

        // Ensure execute method is properly bound
        if (nodeDefinition.execute && typeof nodeDefinition.execute === 'function') {
          boundNode.execute = nodeDefinition.execute.bind(boundNode);
        }

        return boundNode;
      } catch (error) {
        this.logger?.error('[Supabase Vector Store] Failed to get embeddings service', {
          error: error.message,
        });
        return null;
      }
    }

    return null;
  },

  /**
   * Generate embeddings using connected service
   * @private
   */
  _generateEmbeddings: async function(text, metadata = {}) {
    const embeddingsService = await this._getEmbeddingsService();

    if (!embeddingsService) {
      throw new Error('Embeddings service not connected. Please connect an OpenAI Embeddings node to the "Embeddings Service" input.');
    }

    if (!embeddingsService.execute || typeof embeddingsService.execute !== 'function') {
      throw new Error('Invalid embeddings service. The connected node must have an execute method.');
    }

    const serviceName = embeddingsService.identifier || embeddingsService.displayName || 'Embeddings Service';
    const input = { text, metadata };

    this.logger?.info('[Supabase Vector Store] Generating embeddings via service', {
      serviceName,
      textLength: text.length,
    });

    // Use automatic logging wrapper
    return this.withServiceLogging(serviceName, async () => {
      const result = await embeddingsService.execute({
        main: [[{ json: input }]]
      });

      if (!result || !result[0] || !result[0].main || !result[0].main[0]) {
        throw new Error('Embeddings service returned invalid result');
      }

      const embeddingsResult = result[0].main[0].json;

      if (!embeddingsResult.success) {
        throw new Error(`Embeddings generation failed: ${embeddingsResult.error || 'Unknown error'}`);
      }

      return embeddingsResult;
    }, input);
  },
};
