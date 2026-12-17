module.exports = {


  /**
   * Discover connected agent nodes
   * @private
   * @returns {Promise<Array>} Array of connected agent nodes with their configs
   */
  _discoverAgentNodes: async function() {
    const agentNodes = [];

    this.logger?.info('[Supervisor] _discoverAgentNodes called');

    const inputData = await this.getInputData?.('agentService');

    this.logger?.info('[Supervisor] getInputData result for agentService', {
      hasInputData: !!inputData,
      inputDataKeys: inputData ? Object.keys(inputData) : [],
      agentServiceExists: !!(inputData && inputData.agentService),
      agentServiceLength: inputData?.agentService?.length || 0,
    });

    if (!inputData || !inputData.agentService) {
      throw new Error('Supervisor Agent requires at least one connected worker agent');
    }

    const serviceNodes = inputData.agentService;
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      throw new Error('Supervisor Agent requires at least one connected worker agent');
    }

    this.logger?.info('[Supervisor] Discovering agent nodes', {
      count: serviceNodes.length,
      types: serviceNodes.map(n => n.type),
    });

    for (const serviceNodeRef of serviceNodes) {
      this.logger?.info('[Supervisor] Processing agent service node', {
        type: serviceNodeRef.type,
        nodeId: serviceNodeRef.nodeId,
        hasInputData: !!serviceNodeRef.inputData,
        inputDataKeys: serviceNodeRef.inputData ? Object.keys(serviceNodeRef.inputData) : [],
        parameters: serviceNodeRef.parameters,
      });

      try {
        if (!global.nodeService) {
          this.logger?.error('[Supervisor] global.nodeService not available');
          continue;
        }

        const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);
        const serviceNodeConfig = serviceNodeRef;

        // Create bound instance
        const boundNode = Object.create(nodeDefinition);
        boundNode._serviceNodeId = serviceNodeConfig.nodeId;
        boundNode._executionId = this._executionId;
        boundNode._userId = this.userId;
        boundNode._config = serviceNodeConfig.parameters || {};

        // IMPORTANT: Pass the worker's nested service connections
        // This comes from the execution engine's getNestedServiceConnections
        boundNode._inputData = serviceNodeConfig.inputData || {};

        this.logger?.info('[Supervisor] Setting _inputData on worker', {
          workerNodeId: serviceNodeConfig.nodeId,
          inputDataKeys: Object.keys(boundNode._inputData),
          modelServiceCount: boundNode._inputData.modelService?.length || 0,
          toolServiceCount: boundNode._inputData.toolService?.length || 0,
        });

        // Copy helper methods from Supervisor context
        boundNode.logger = this.logger;
        boundNode.helpers = this.helpers;
        boundNode.resolveValue = this.resolveValue;

        // Create getNodeParameter for the worker
        boundNode.getNodeParameter = (paramName) => {
          return serviceNodeConfig.parameters?.[paramName];
        };

        // Create getInputData for the worker to discover its own services
        // This uses the nested inputData from the execution engine
        boundNode.getInputData = async (inputName) => {
          this.logger?.debug('[Supervisor] Worker getInputData called', {
            inputName,
            hasData: !!(serviceNodeConfig.inputData && serviceNodeConfig.inputData[inputName]),
          });
          if (serviceNodeConfig.inputData && serviceNodeConfig.inputData[inputName]) {
            return { [inputName]: serviceNodeConfig.inputData[inputName] };
          }
          return null;
        };

        // Create getCredentials for the worker
        boundNode.getCredentials = async (credentialType) => {
          const credentialId = this._getCredentialId(serviceNodeConfig, credentialType);
          if (!credentialId) {
            throw new Error(`No credential of type '${credentialType}' available`);
          }
          if (!global.credentialService) {
            throw new Error('Credential service not available');
          }
          return await global.credentialService.getCredentialForExecution(
            credentialId,
            this.userId || 'unknown'
          );
        };

        agentNodes.push(boundNode);

        const nestedServices = Object.keys(serviceNodeConfig.inputData || {});
        this.logger?.info('[Supervisor] Discovered agent', {
          type: serviceNodeRef.type,
          name: serviceNodeConfig.parameters?.name || 'Unnamed Agent',
          hasNestedServices: nestedServices.length > 0,
          nestedServices: nestedServices,
          modelServiceDetails: serviceNodeConfig.inputData?.modelService?.map(m => m.type) || [],
          toolServiceDetails: serviceNodeConfig.inputData?.toolService?.map(t => t.type) || [],
        });
      } catch (error) {
        this.logger?.error('[Supervisor] Failed to discover agent', {
          type: serviceNodeRef.type,
          error: error.message,
        });
      }
    }

    if (agentNodes.length === 0) {
      throw new Error('No valid worker agents found. Please connect Worker Agent nodes.');
    }

    this.logger?.info('[Supervisor] Agent discovery complete', {
      totalAgents: agentNodes.length,
    });

    return agentNodes;
  },

  /**
   * Get credential ID from service node configuration
   * @private
   */
  _getCredentialId: function(serviceNodeConfig, credentialType) {
    if (serviceNodeConfig.credentials?.[credentialType]) {
      return serviceNodeConfig.credentials[credentialType];
    }

    if (serviceNodeConfig.credentials) {
      for (const value of Object.values(serviceNodeConfig.credentials)) {
        if (typeof value === 'string' && value.startsWith('cred_')) {
          return value;
        }
      }
    }

    return null;
  },

  /**
   * Discover connected model node (required)
   * @private
   * @returns {Promise<Object>} Model node
   */
  _discoverModelNode: async function() {
    const inputData = await this.getInputData?.('modelService');

    if (!inputData || !inputData.modelService) {
      throw new Error('Supervisor Agent requires a connected Model node');
    }

    const serviceNodes = inputData.modelService;
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      throw new Error('Supervisor Agent requires a connected Model node');
    }

    const serviceNodeRef = serviceNodes[0];

    if (!global.nodeService) {
      throw new Error('Node service not available');
    }

    const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);
    const serviceNodeConfig = serviceNodeRef;

    const boundNode = Object.create(nodeDefinition);
    boundNode._serviceNodeId = serviceNodeConfig.nodeId;
    boundNode._executionId = this._executionId;
    boundNode._userId = this.userId;
    boundNode.logger = this.logger;
    boundNode.helpers = this.helpers;

    boundNode.getNodeParameter = (paramName) => {
      return serviceNodeConfig.parameters?.[paramName];
    };

    boundNode.getCredentials = async (credentialType) => {
      let credentialId;
      if (Array.isArray(serviceNodeConfig.credentials)) {
        credentialId = serviceNodeConfig.credentials[0];
      } else {
        credentialId = this._getCredentialId(serviceNodeConfig, credentialType);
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

    if (!boundNode.chat || typeof boundNode.chat !== 'function') {
      throw new Error('Invalid Model node: missing chat method');
    }

    return boundNode;
  },

  /**
   * Discover connected memory node (optional)
   * @private
   * @returns {Promise<Object|null>} Memory node or null
   */
  _discoverMemoryNode: async function() {
    const inputData = await this.getInputData?.('memoryService');

    if (!inputData || !inputData.memoryService) {
      return null;
    }

    const serviceNodes = inputData.memoryService;
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      return null;
    }

    const serviceNodeRef = serviceNodes[0];

    try {
      const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);
      const serviceNodeConfig = serviceNodeRef;

      const boundNode = Object.create(nodeDefinition);
      boundNode._serviceNodeId = serviceNodeConfig.nodeId;
      boundNode.logger = this.logger;

      boundNode.getNodeParameter = (paramName) => {
        return serviceNodeConfig.parameters?.[paramName];
      };

      if (!boundNode.getMessages || typeof boundNode.getMessages !== 'function') {
        return null;
      }

      return boundNode;
    } catch (error) {
      this.logger?.warn('[Supervisor] Failed to discover memory node', {
        error: error.message,
      });
      return null;
    }
  },
};
