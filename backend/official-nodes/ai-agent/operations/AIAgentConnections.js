module.exports = {

  /**
   * Get credential ID from service node configuration
   * @private
   * @param {Object} serviceNodeConfig - Service node configuration
   * @param {string} credentialType - Type of credential to find
   * @returns {string|null} Credential ID or null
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
   * Get connected node from input
   * @private
   * @param {string} inputName - Name of the input connection
   * @returns {Object|null} The connected node instance or null
   */
  _getConnectedNode: async function(inputName) {
    // Get the input data for this connection
    const inputData = await this.getInputData?.(inputName);

    if (!inputData || !inputData[inputName]) {
      this.logger?.debug('[AI Agent] No input data found', { inputName });
      return null;
    }

    // Service inputs contain an array of node references
    const serviceNodes = inputData[inputName];
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      this.logger?.debug('[AI Agent] Service nodes not found or empty', { inputName });
      return null;
    }

    // Get the first connected service node
    const serviceNodeRef = serviceNodes[0];

    this.logger?.debug('[AI Agent] Found service node', {
      inputName,
      nodeId: serviceNodeRef.nodeId,
      type: serviceNodeRef.type,
    });

    // Get the node definition from the node registry
    if (global.nodeService) {
      try {
        const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);

        // Service nodes are passed with their configuration in the inputData
        // The serviceNodeRef contains the node configuration
        const serviceNodeConfig = serviceNodeRef;

        // Create a bound instance with a custom context that includes:
        // 1. The service node's own parameters and credentials
        // 2. Access to helper methods from the current execution context
        const boundNode = Object.create(nodeDefinition);

        // Store service node ID, execution ID, and user ID for event emission and credential access
        boundNode._serviceNodeId = serviceNodeConfig.nodeId;
        boundNode._executionId = this._executionId;
        boundNode._userId = this.userId; // userId is exposed in the execution context

        // Copy helper methods and logger from current context
        boundNode.logger = this.logger;
        boundNode.helpers = this.helpers;
        boundNode.resolveValue = this.resolveValue;
        boundNode.resolvePath = this.resolvePath;
        boundNode.extractJsonData = this.extractJsonData;

        // Create a getNodeParameter function that reads from the service node's parameters
        boundNode.getNodeParameter = (paramName) => {
          return serviceNodeConfig.parameters?.[paramName];
        };

        // Create a getCredentials function that reads from the service node's credentials
        boundNode.getCredentials = async (credentialType) => {
          this.logger?.debug('[AI Agent] Service node requesting credentials', {
            credentialType,
            serviceNodeId: serviceNodeConfig.nodeId,
            serviceNodeType: serviceNodeRef.type,
            hasCredentials: !!serviceNodeConfig.credentials,
            credentialsType: Array.isArray(serviceNodeConfig.credentials) ? 'array' : typeof serviceNodeConfig.credentials,
            credentialsValue: serviceNodeConfig.credentials,
            hasParameters: !!serviceNodeConfig.parameters,
            parametersKeys: serviceNodeConfig.parameters ? Object.keys(serviceNodeConfig.parameters) : [],
          });

          // Handle legacy array format
          let credentialId;
          if (Array.isArray(serviceNodeConfig.credentials)) {
            credentialId = serviceNodeConfig.credentials[0];
            this.logger?.debug('[AI Agent] Using array format credential', {
              credentialId,
            });
          } else {
            credentialId = this._getCredentialId(serviceNodeConfig, credentialType);
            this.logger?.debug('[AI Agent] Using _getCredentialId result', {
              credentialId,
            });
          }

          if (!credentialId) {
            this.logger?.error('[AI Agent] No credential ID found', {
              credentialType,
              serviceNodeType: serviceNodeRef.type,
              hasCredentials: !!serviceNodeConfig.credentials,
              credentialsKeys: serviceNodeConfig.credentials ? Object.keys(serviceNodeConfig.credentials) : [],
              credentialsValues: serviceNodeConfig.credentials ? Object.values(serviceNodeConfig.credentials) : [],
              hasParameters: !!serviceNodeConfig.parameters,
              parametersKeys: serviceNodeConfig.parameters ? Object.keys(serviceNodeConfig.parameters) : [],
              parametersValues: serviceNodeConfig.parameters ? Object.values(serviceNodeConfig.parameters) : [],
            });
            throw new Error(`No credential of type '${credentialType}' available`);
          }

          this.logger?.debug('[AI Agent] Found credential ID', {
            credentialType,
            credentialId,
          });

          // Use the global credential service to fetch the actual credential data
          if (!global.credentialService) {
            this.logger?.error('[AI Agent] global.credentialService not available');
            throw new Error('Credential service not available');
          }

          try {
            const userId = this._userId || this.userId || 'unknown';
            const credentialData = await global.credentialService.getCredentialForExecution(
              credentialId,
              userId
            );

            this.logger?.debug('[AI Agent] Successfully fetched credential', {
              credentialType,
              hasData: !!credentialData,
            });

            return credentialData;
          } catch (error) {
            this.logger?.error('[AI Agent] Failed to fetch credential', {
              credentialType,
              error: error.message,
            });
            throw new Error(`Failed to fetch credential: ${error.message}`);
          }
        };

        return boundNode;
      } catch (error) {
        this.logger?.error('[AI Agent] Failed to get node definition', {
          identifier: serviceNodeRef.type,
          error: error.message,
        });
        return null;
      }
    }

    this.logger?.error('[AI Agent] global.nodeService not available');
    return null;
  },

  /**
   * Discover connected Model node (required)
   * @private
   * @returns {Object} The connected Model node instance
   */
  _discoverModelNode: async function() {
    // Get the Model node from the 'modelService' input connection
    const modelNode = await this._getConnectedNode('modelService');

    if (!modelNode) {
      throw new Error('AI Agent requires a connected Model node. Please connect a Model node to the "model" input.');
    }

    // Validate it's a Model node by checking if it has the required methods
    // Model nodes must implement the ModelNodeInterface (chat, supportsTools, etc.)
    if (!modelNode.chat || typeof modelNode.chat !== 'function') {
      throw new Error(`Invalid Model node: ${modelNode.type} does not implement the required 'chat' method`);
    }

    return modelNode;
  },

  /**
   * Discover connected Memory node (optional)
   * @private
   * @returns {Object|null} The connected Memory node instance or null
   */
  _discoverMemoryNode: async function() {
    // Get the Memory node from the 'memoryService' input connection
    const memoryNode = await this._getConnectedNode('memoryService');

    if (!memoryNode) {
      this.logger?.info('[AI Agent] No Memory node connected - agent will not persist conversation history');
      return null;
    }

    // Validate it's a Memory node by checking if it has the required methods
    // Memory nodes must implement the MemoryNodeInterface (getMessages, addMessage, clear)
    if (!memoryNode.getMessages || typeof memoryNode.getMessages !== 'function') {
      this.logger?.warn('[AI Agent] Invalid Memory node - missing required methods', {
        type: memoryNode.type,
      });
      return null;
    }

    return memoryNode;
  },

  /**
   * Discover connected Tool nodes (optional, multiple)
   * @private
   * @returns {Array} Array of connected Tool node instances
   */
  _discoverToolNodes: async function() {
    const toolNodes = [];

    // Get the input data for tools connection
    const inputData = await this.getInputData?.('toolService');

    if (!inputData || !inputData.toolService) {
      this.logger?.debug('[AI Agent] No tool nodes connected');
      return toolNodes;
    }

    // Service inputs contain an array of node references
    const serviceNodes = inputData.toolService;
    if (!Array.isArray(serviceNodes) || serviceNodes.length === 0) {
      this.logger?.debug('[AI Agent] Tool nodes array is empty');
      return toolNodes;
    }

    this.logger?.debug('[AI Agent] Found tool node references', {
      count: serviceNodes.length,
      types: serviceNodes.map(n => n.type),
    });

    // Process each connected tool node
    for (const serviceNodeRef of serviceNodes) {
      try {
        // Get the node definition from the node registry
        if (!global.nodeService) {
          this.logger?.error('[AI Agent] global.nodeService not available');
          continue;
        }

        const nodeDefinition = await global.nodeService.getNodeDefinition(serviceNodeRef.type);

        // Service nodes are passed with their configuration in the inputData
        const serviceNodeConfig = serviceNodeRef;

        // Create a bound instance with a custom context
        const boundNode = Object.create(nodeDefinition);

        // Store service node ID, execution ID, and user ID
        boundNode._serviceNodeId = serviceNodeConfig.nodeId;
        boundNode._executionId = this._executionId;
        boundNode._userId = this.userId;

        // Copy helper methods and logger from current context
        boundNode.logger = this.logger;
        boundNode.helpers = this.helpers;
        boundNode.resolveValue = this.resolveValue;
        boundNode.resolvePath = this.resolvePath;
        boundNode.extractJsonData = this.extractJsonData;

        // Create a getNodeParameter function
        boundNode.getNodeParameter = (paramName) => {
          return serviceNodeConfig.parameters?.[paramName];
        };

        // Create a getCredentials function
        boundNode.getCredentials = async (credentialType) => {
          this.logger?.debug('[AI Agent] Tool node requesting credentials', {
            credentialType,
            serviceNodeId: serviceNodeConfig.nodeId,
            toolType: serviceNodeRef.type,
            hasCredentials: !!serviceNodeConfig.credentials,
            credentialsType: Array.isArray(serviceNodeConfig.credentials) ? 'array' : typeof serviceNodeConfig.credentials,
            credentialsValue: serviceNodeConfig.credentials,
            hasParameters: !!serviceNodeConfig.parameters,
            parametersKeys: serviceNodeConfig.parameters ? Object.keys(serviceNodeConfig.parameters) : [],
          });

          // Handle legacy array format
          let credentialId;
          if (Array.isArray(serviceNodeConfig.credentials)) {
            credentialId = serviceNodeConfig.credentials[0];
            this.logger?.debug('[AI Agent] Using array format credential for tool', {
              credentialId,
            });
          } else {
            credentialId = this._getCredentialId(serviceNodeConfig, credentialType);
            this.logger?.debug('[AI Agent] Using _getCredentialId result for tool', {
              credentialId,
            });
          }

          if (!credentialId) {
            this.logger?.error('[AI Agent] No credential ID found for tool', {
              credentialType,
              toolType: serviceNodeRef.type,
              hasCredentials: !!serviceNodeConfig.credentials,
              credentialsKeys: serviceNodeConfig.credentials ? Object.keys(serviceNodeConfig.credentials) : [],
              credentialsValues: serviceNodeConfig.credentials ? Object.values(serviceNodeConfig.credentials) : [],
              hasParameters: !!serviceNodeConfig.parameters,
              parametersKeys: serviceNodeConfig.parameters ? Object.keys(serviceNodeConfig.parameters) : [],
              parametersValues: serviceNodeConfig.parameters ? Object.values(serviceNodeConfig.parameters) : [],
            });
            throw new Error(`No credential of type '${credentialType}' available for tool ${serviceNodeRef.type}`);
          }

          this.logger?.debug('[AI Agent] Found credential ID for tool', {
            credentialType,
            credentialId,
            toolType: serviceNodeRef.type,
          });

          // Use the global credential service
          if (!global.credentialService) {
            this.logger?.error('[AI Agent] global.credentialService not available');
            throw new Error('Credential service not available');
          }

          try {
            const userId = this._userId || this.userId || 'unknown';
            const credentialData = await global.credentialService.getCredentialForExecution(
              credentialId,
              userId
            );

            this.logger?.debug('[AI Agent] Successfully fetched credential for tool', {
              credentialType,
              hasData: !!credentialData,
              toolType: serviceNodeRef.type,
            });

            return credentialData;
          } catch (error) {
            this.logger?.error('[AI Agent] Failed to fetch credential for tool', {
              credentialType,
              error: error.message,
              toolType: serviceNodeRef.type,
            });
            throw new Error(`Failed to fetch credential: ${error.message}`);
          }
        };

        // Validate it's a Tool node by checking if it has the required methods
        if (boundNode.getDefinition && typeof boundNode.getDefinition === 'function' &&
            boundNode.executeTool && typeof boundNode.executeTool === 'function') {
          toolNodes.push(boundNode);
          this.logger?.debug('[AI Agent] Successfully bound tool node', {
            type: serviceNodeRef.type,
            nodeId: serviceNodeConfig.nodeId,
          });
        } else {
          this.logger?.warn('[AI Agent] Invalid Tool node - missing required methods', {
            type: serviceNodeRef.type,
          });
        }
      } catch (error) {
        this.logger?.error('[AI Agent] Failed to bind tool node', {
          type: serviceNodeRef.type,
          error: error.message,
        });
      }
    }

    if (toolNodes.length > 0) {
      this.logger?.info('[AI Agent] Discovered Tool nodes', {
        count: toolNodes.length,
        types: toolNodes.map(n => n.type),
      });
    } else {
      this.logger?.warn('[AI Agent] No valid tool nodes discovered');
    }

    return toolNodes;
  },
};
