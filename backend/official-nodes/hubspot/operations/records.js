const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  async handleContact(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    const baseUrl = "https://api.hubapi.com/crm/v3/objects/contacts";

    switch (operation) {
      case "create": {
        const props = this.convertPropertiesToObject(item);
        const payload = { properties: props };
        const response = await this.makeRequest("POST", baseUrl, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, id: response.id, ...response };
      }

      case "get": {
        const email = this.resolveValue(this.getNodeParameter("email"), item.json);
        const propertiesReturn = parameter(this, "propertiesReturn", []);
        const props = typeof propertiesReturn === "string" ? JSON.parse(propertiesReturn) : propertiesReturn;

        const url = `${baseUrl}?limit=1&after=0`;
        const params = props.length > 0 ? `&properties=${props.join(",")}` : "";
        const response = await this.makeRequest("GET", `${url}${params}`, null, apiKey, timeout, maxRetries, retryDelay);

        const contact = response.results?.find(c => c.properties?.email === email);
        if (!contact) throw new Error(`Contact with email ${email} not found`);
        return { success: true, ...contact };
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
        const propertiesReturn = parameter(this, "propertiesReturn", []);
        const props = typeof propertiesReturn === "string" ? JSON.parse(propertiesReturn) : propertiesReturn;

        let url = `${baseUrl}?limit=${limit}`;
        if (after) url += `&after=${after}`;
        if (props.length > 0) url += `&properties=${props.join(",")}`;

        const response = await this.makeRequest("GET", url, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "search": {
        const filter = parameter(this, "filter", {});
        const filterObj = typeof filter === "string" ? JSON.parse(filter) : filter;
        const limit = parameter(this, "limit", 10);

        const payload = {
          filterGroups: [{ filters: [filterObj] }],
          limit,
        };

        const response = await this.makeRequest("POST", `${baseUrl}/search`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "batchCreate": {
        const inputs = this.getNodeParameter("inputs");
        const inputsArray = typeof inputs === "string" ? JSON.parse(inputs) : inputs;
        const payload = { inputs: inputsArray };
        const response = await this.makeRequest("POST", `${baseUrl}/batch/create`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "batchUpdate": {
        const inputs = this.getNodeParameter("inputs");
        const inputsArray = typeof inputs === "string" ? JSON.parse(inputs) : inputs;
        const payload = { inputs: inputsArray };
        const response = await this.makeRequest("POST", `${baseUrl}/batch/update`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      default:
        throw new Error(`Unknown contact operation: ${operation}`);
    }
  },

  async handleCompany(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    const baseUrl = "https://api.hubapi.com/crm/v3/objects/companies";

    switch (operation) {
      case "create": {
        const props = this.convertPropertiesToObject(item);
        const payload = { properties: props };
        const response = await this.makeRequest("POST", baseUrl, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, id: response.id, ...response };
      }

      case "get": {
        const domain = this.resolveValue(this.getNodeParameter("domain"), item.json);
        const propertiesReturn = parameter(this, "propertiesReturn", []);
        const props = typeof propertiesReturn === "string" ? JSON.parse(propertiesReturn) : propertiesReturn;

        const url = `${baseUrl}?limit=1&after=0`;
        const params = props.length > 0 ? `&properties=${props.join(",")}` : "";
        const response = await this.makeRequest("GET", `${url}${params}`, null, apiKey, timeout, maxRetries, retryDelay);

        const company = response.results?.find(c => c.properties?.domain === domain);
        if (!company) throw new Error(`Company with domain ${domain} not found`);
        return { success: true, ...company };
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
        const propertiesReturn = parameter(this, "propertiesReturn", []);
        const props = typeof propertiesReturn === "string" ? JSON.parse(propertiesReturn) : propertiesReturn;

        let url = `${baseUrl}?limit=${limit}`;
        if (after) url += `&after=${after}`;
        if (props.length > 0) url += `&properties=${props.join(",")}`;

        const response = await this.makeRequest("GET", url, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "search": {
        const filter = parameter(this, "filter", {});
        const filterObj = typeof filter === "string" ? JSON.parse(filter) : filter;
        const limit = parameter(this, "limit", 10);

        const payload = {
          filterGroups: [{ filters: [filterObj] }],
          limit,
        };

        const response = await this.makeRequest("POST", `${baseUrl}/search`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "batchCreate": {
        const inputs = this.getNodeParameter("inputs");
        const inputsArray = typeof inputs === "string" ? JSON.parse(inputs) : inputs;
        const payload = { inputs: inputsArray };
        const response = await this.makeRequest("POST", `${baseUrl}/batch/create`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "batchUpdate": {
        const inputs = this.getNodeParameter("inputs");
        const inputsArray = typeof inputs === "string" ? JSON.parse(inputs) : inputs;
        const payload = { inputs: inputsArray };
        const response = await this.makeRequest("POST", `${baseUrl}/batch/update`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      default:
        throw new Error(`Unknown company operation: ${operation}`);
    }
  },

  async handleDeal(operation, item, apiKey, timeout, maxRetries, retryDelay) {
    const baseUrl = "https://api.hubapi.com/crm/v3/objects/deals";

    switch (operation) {
      case "create": {
        const props = this.convertPropertiesToObject(item);
        const payload = { properties: props };
        const response = await this.makeRequest("POST", baseUrl, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, id: response.id, ...response };
      }

      case "get": {
        const objectId = this.resolveValue(this.getNodeParameter("objectId"), item.json);
        const propertiesReturn = parameter(this, "propertiesReturn", []);
        const props = typeof propertiesReturn === "string" ? JSON.parse(propertiesReturn) : propertiesReturn;

        let url = `${baseUrl}/${objectId}`;
        if (props.length > 0) url += `?properties=${props.join(",")}`;

        const response = await this.makeRequest("GET", url, null, apiKey, timeout, maxRetries, retryDelay);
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
        const propertiesReturn = parameter(this, "propertiesReturn", []);
        const props = typeof propertiesReturn === "string" ? JSON.parse(propertiesReturn) : propertiesReturn;

        let url = `${baseUrl}?limit=${limit}`;
        if (after) url += `&after=${after}`;
        if (props.length > 0) url += `&properties=${props.join(",")}`;

        const response = await this.makeRequest("GET", url, null, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "search": {
        const filter = parameter(this, "filter", {});
        const filterObj = typeof filter === "string" ? JSON.parse(filter) : filter;
        const limit = parameter(this, "limit", 10);

        const payload = {
          filterGroups: [{ filters: [filterObj] }],
          limit,
        };

        const response = await this.makeRequest("POST", `${baseUrl}/search`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "batchCreate": {
        const inputs = this.getNodeParameter("inputs");
        const inputsArray = typeof inputs === "string" ? JSON.parse(inputs) : inputs;
        const payload = { inputs: inputsArray };
        const response = await this.makeRequest("POST", `${baseUrl}/batch/create`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      case "batchUpdate": {
        const inputs = this.getNodeParameter("inputs");
        const inputsArray = typeof inputs === "string" ? JSON.parse(inputs) : inputs;
        const payload = { inputs: inputsArray };
        const response = await this.makeRequest("POST", `${baseUrl}/batch/update`, payload, apiKey, timeout, maxRetries, retryDelay);
        return { success: true, ...response };
      }

      default:
        throw new Error(`Unknown deal operation: ${operation}`);
    }
  },
};
