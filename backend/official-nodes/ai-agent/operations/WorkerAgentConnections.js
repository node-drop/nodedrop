module.exports = {

  /**
   * Get credential ID from service node configuration
   * @private
   */
  _getCredentialId: function(serviceNodeConfig, credentialType) {
    // Strategy 1: Direct type mapping in credentials object
    if (serviceNodeConfig.credentials?.[credentialType]) {
      return serviceNodeConfig.credentials[credentialType];
    }

    // Strategy 2: Find any credential ID in credentials object
    if (serviceNodeConfig.credentials) {
      for (const value of Object.values(serviceNodeConfig.credentials)) {
        // Check if it's a string that looks like a credential ID (starts with 'c' and is long enough)
        if (typeof value === 'string' && value.length > 10 && value.match(/^c[0-9a-f]{30,}$/)) {
          return value;
        }
      }
    }

    // Strategy 3: Find credential ID in parameters (fallback)
    if (serviceNodeConfig.parameters) {
      for (const value of Object.values(serviceNodeConfig.parameters)) {
        // Check if it's a string that looks like a credential ID
        if (typeof value === 'string' && value.length > 10 && value.match(/^c[0-9a-f]{30,}$/)) {
          return value;
        }
      }
    }

    return null;
  },

  /**
   * Discover connected Model node
   * @private
   */
  _discoverModelNode: async function() {
    this.logger?.info('[Worker Agent] _discoverModelNode called', {
      hasGetInputData: typeof this.getInputData === 'function',
      has_inputData: !!this._inputData,
      _inputDataKeys: this._inputData ? Object.keys(this._inputData) : [],
    });

    // First try to get from injected getInputData (when called normally)
    const inputData = await this.getInputData?.('modelService');

    this.logger?.info('[Worker Agent] getInputData result for modelService', {
      hasInputData: !!inputData,
      inputDataKeys: inputData ? Object.keys(inputData) : [],
      modelServiceExists: !!(inputData && inputData.modelService),
      modelServiceLength: inputData?.modelService?.length || 0,
    });

    if (inputData && inputData.modelService) {
      const serviceNodes = inputData.modelService;
      if (Array.isArray(serviceNodes) && serviceNodes.length > 0) {
        this.logger?.info('[Worker Agent] Found model via getInputData', {
          modelType: serviceNodes[0].type,
        });
        return await this._bindServiceNode(serviceNodes[0], 'model');
      }
    }

    // Fallback: Check if inputData was passed via _inputData (from Supervisor)
    this.logger?.info('[Worker Agent] Checking _inputData fallback', {
      has_inputData: !!this._inputData,
      hasModelService: !!(this._inputData?.modelService),
      modelServiceLength: this._inputData?.modelService?.length || 0,
    });

    if (this._inputData?.modelService) {
      const serviceNodes = this._inputData.modelService;
      if (Array.isArray(serviceNodes) && serviceNodes.length > 0) {
        this.logger?.info('[Worker Agent] Found model via _inputData', {
          modelType: serviceNodes[0].type,
        });
        return await this._bindServiceNode(serviceNodes[0], 'model');
      }
    }

    this.logger?.error('[Worker Agent] No model found');
    throw new Error('Worker Agent requires a connected Model node');
  },

  /**
   * Bind a service node reference to a usable node instance
   * @private
   */
  _bindServiceNode: async function(serviceNodeRef, nodeType) {
    this.logger?.info('[Worker Agent] _bindServiceNode called', {
      nodeType,
      serviceNodeType: serviceNodeRef.type,
      serviceNodeId: serviceNodeRef.nodeId,
    });

    if (!global.nodeService) {
      throw new Error('Node service not available');
    }

    const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);
    const serviceNodeConfig = serviceNodeRef;

    const boundNode = Object.create(nodeDefinition);
    boundNode._serviceNodeId = serviceNodeConfig.nodeId;
    boundNode._executionId = this._executionId;
    boundNode._userId = this._userId;
    boundNode.logger = this.logger;

    boundNode.getNodeParameter = (paramName) => {
      return serviceNodeConfig.parameters?.[paramName];
    };

    boundNode.getCredentials = async (credentialType) => {
      this.logger?.debug('[Worker Agent] getCredentials called', {
        credentialType,
        hasCredentials: !!serviceNodeConfig.credentials,
        credentialsType: Array.isArray(serviceNodeConfig.credentials) ? 'array' : typeof serviceNodeConfig.credentials,
        credentialsValue: serviceNodeConfig.credentials,
        serviceNodeType: serviceNodeRef.type,
        serviceNodeId: serviceNodeConfig.nodeId,
      });

      let credentialId;
      if (Array.isArray(serviceNodeConfig.credentials)) {
        credentialId = serviceNodeConfig.credentials[0];
        this.logger?.debug('[Worker Agent] Credentials is array', {
          credentialId,
          arrayLength: serviceNodeConfig.credentials.length,
        });
      } else {
        credentialId = this._getCredentialId(serviceNodeConfig, credentialType);
        this.logger?.debug('[Worker Agent] Credentials from _getCredentialId', {
          credentialId,
        });
      }

      if (!credentialId) {
        this.logger?.error('[Worker Agent] No credential ID found', {
          credentialType,
          serviceNodeType: serviceNodeRef.type,
          hasCredentials: !!serviceNodeConfig.credentials,
          credentialsKeys: serviceNodeConfig.credentials ? Object.keys(serviceNodeConfig.credentials) : [],
          credentialsValues: serviceNodeConfig.credentials ? Object.values(serviceNodeConfig.credentials) : [],
        });
        throw new Error(`No credential of type '${credentialType}' available`);
      }

      if (!global.credentialService) {
        throw new Error('Credential service not available');
      }

      return await global.credentialService.getCredentialForExecution(
        credentialId,
        this._userId || 'unknown'
      );
    };

    // Validate based on node type
    if (nodeType === 'model' && (!boundNode.chat || typeof boundNode.chat !== 'function')) {
      throw new Error('Invalid Model node: missing chat method');
    }

    if (nodeType === 'tool' && (!boundNode.getDefinition || !boundNode.executeTool)) {
      throw new Error('Invalid Tool node: missing required methods');
    }

    this.logger?.info('[Worker Agent] Service node bound successfully', {
      nodeType,
      serviceNodeType: serviceNodeRef.type,
    });

    return boundNode;
  },

  /**
   * Discover connected Memory node
   * @private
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

    try {
      const serviceNodeRef = serviceNodes[0];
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
      this.logger?.warn('[Worker Agent] Failed to discover memory node', {
        error: error.message,
      });
      return null;
    }
  },

  /**
   * Discover connected Tool nodes
   * @private
   */
  _discoverToolNodes: async function() {
    const toolNodes = [];

    // First try to get from injected getInputData (when called normally)
    let inputData = await this.getInputData?.('toolService');

    // Fallback: Check if inputData was passed via _inputData (from Supervisor)
    if ((!inputData || !inputData.toolService) && this._inputData?.toolService) {
      inputData = { toolService: this._inputData.toolService };
    }

    if (!inputData || !inputData.toolService) {
      return toolNodes;
    }

    const serviceNodes = inputData.toolService;
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      return toolNodes;
    }

    for (const serviceNodeRef of serviceNodes) {
      try {
        const boundNode = await this._bindServiceNode(serviceNodeRef, 'tool');
        if (boundNode.getDefinition && boundNode.executeTool) {
          toolNodes.push(boundNode);
        }
      } catch (error) {
        this.logger?.error('[Worker Agent] Failed to bind tool node', {
          type: serviceNodeRef.type,
          error: error.message,
        });
      }
    }

    return toolNodes;
  },
};
