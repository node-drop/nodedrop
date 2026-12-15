const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  async handlePipeline(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    const baseUrl = "https://api.hubapi.com/crm/v3/pipelines/deals";

    switch (operation) {
      case "list": {
        const response = await this.makeRequest("GET", baseUrl, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "get": {
        const pipelineId = this.resolveValue(this.getNodeParameter("pipelineId"), item.json);
        const response = await this.makeRequest("GET", `${baseUrl}/${pipelineId}`, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "getStages": {
        const pipelineId = this.resolveValue(this.getNodeParameter("pipelineId"), item.json);
        const response = await this.makeRequest("GET", `${baseUrl}/${pipelineId}/stages`, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      default:
        throw new Error(`Unknown pipeline operation: ${operation}`);
    }
  },

  async handleCustomObject(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    const objectType = this.resolveValue(this.getNodeParameter("objectType"), item.json);
    const baseUrl = `https://api.hubapi.com/crm/v3/objects/${objectType}`;

    switch (operation) {
      case "create": {
        const props = this.convertPropertiesToObject(item);
        const payload = { properties: props };
        const response = await this.makeRequest("POST", baseUrl, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, id: response.id, ...response };
      }

      case "get": {
        const objectId = this.resolveValue(this.getNodeParameter("objectId"), item.json);
        const response = await this.makeRequest("GET", `${baseUrl}/${objectId}`, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "update": {
        const objectId = this.resolveValue(this.getNodeParameter("objectId"), item.json);
        const props = this.convertPropertiesToObject(item);
        const payload = { properties: props };
        const response = await this.makeRequest("PATCH", `${baseUrl}/${objectId}`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, id: response.id, ...response };
      }

      case "delete": {
        const objectId = this.resolveValue(this.getNodeParameter("objectId"), item.json);
        await this.makeRequest("DELETE", `${baseUrl}/${objectId}`, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, deleted: true, id: objectId };
      }

      case "list": {
        const limit = parameter(this, "limit", 10);
        const after = this.resolveValue(parameter(this, "after", ""), item.json);

        let url = `${baseUrl}?limit=${limit}`;
        if (after) url += `&after=${after}`;

        const response = await this.makeRequest("GET", url, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      default:
        throw new Error(`Unknown custom object operation: ${operation}`);
    }
  },

  async handleAssociation(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    switch (operation) {
      case "create": {
        const fromObjectType = this.resolveValue(this.getNodeParameter("fromObjectType"), item.json);
        const fromObjectId = this.resolveValue(this.getNodeParameter("fromObjectId"), item.json);
        const toObjectType = this.resolveValue(this.getNodeParameter("toObjectType"), item.json);
        const toObjectId = this.resolveValue(this.getNodeParameter("toObjectId"), item.json);
        const associationType = this.resolveValue(parameter(this, "associationType", "contact_to_company"), item.json);

        const url = `https://api.hubapi.com/crm/v3/objects/${fromObjectType}/${fromObjectId}/associations/${toObjectType}/${toObjectId}/${associationType}`;
        const response = await this.makeRequest("PUT", url, {}, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "delete": {
        const fromObjectType = this.resolveValue(this.getNodeParameter("fromObjectType"), item.json);
        const fromObjectId = this.resolveValue(this.getNodeParameter("fromObjectId"), item.json);
        const toObjectType = this.resolveValue(this.getNodeParameter("toObjectType"), item.json);
        const toObjectId = this.resolveValue(this.getNodeParameter("toObjectId"), item.json);
        const associationType = this.resolveValue(parameter(this, "associationType", "contact_to_company"), item.json);

        const url = `https://api.hubapi.com/crm/v3/objects/${fromObjectType}/${fromObjectId}/associations/${toObjectType}/${toObjectId}/${associationType}`;
        await this.makeRequest("DELETE", url, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, deleted: true };
      }

      case "list": {
        const fromObjectType = this.resolveValue(this.getNodeParameter("fromObjectType"), item.json);
        const fromObjectId = this.resolveValue(this.getNodeParameter("fromObjectId"), item.json);
        const toObjectType = this.resolveValue(this.getNodeParameter("toObjectType"), item.json);

        const url = `https://api.hubapi.com/crm/v3/objects/${fromObjectType}/${fromObjectId}/associations/${toObjectType}`;
        const response = await this.makeRequest("GET", url, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      default:
        throw new Error(`Unknown association operation: ${operation}`);
    }
  },

  async handleSearch(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    const resource = this.resolveValue(this.getNodeParameter("resource"), item.json);
    const filter = parameter(this, "filter", {});
    const filterObj = typeof filter === "string" ? JSON.parse(filter) : filter;
    const limit = parameter(this, "limit", 10);

    const payload = {
      filterGroups: [{ filters: [filterObj] }],
      limit,
    };

    const url = `https://api.hubapi.com/crm/v3/objects/${resource}/search`;
    const response = await this.makeRequest("POST", url, payload, apiKey, timeout, maxRetries, retryDelay);
    return { success: true, ...response };
  },
};
