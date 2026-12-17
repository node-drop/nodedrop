const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  async createIssue(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const title = this.resolveValue(this.getNodeParameter("title"), item.json);
    const body = this.resolveValue(parameter(this, "body", ""), item.json);
    const labels = this.resolveValue(parameter(this, "labels", ""), item.json);
    const assignees = this.resolveValue(parameter(this, "assignees", ""), item.json);

    if (!owner || !repo || !title) {
      throw new Error("Owner, repository, and title are required");
    }

    const payload = {
      title,
      body: body || undefined,
      labels: labels ? labels.split(",").map(l => l.trim()) : undefined,
      assignees: assignees ? assignees.split(",").map(a => a.trim()) : undefined,
    };

    // Remove undefined fields
    Object.keys(payload).forEach(key => payload[key] === undefined && delete payload[key]);

    this.logger.info("Creating GitHub issue", { owner, repo, title });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/issues`,
      payload,
      credentials,
      "POST",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      issueNumber: response.number,
      title: response.title,
      url: response.html_url,
      state: response.state,
    };
  },

  async updateIssue(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const issueNumber = this.resolveValue(this.getNodeParameter("issueNumber"), item.json);
    const newTitle = this.resolveValue(parameter(this, "newTitle", ""), item.json);
    const newBody = this.resolveValue(parameter(this, "newBody", ""), item.json);
    const state = parameter(this, "state", "open");

    if (!owner || !repo || !issueNumber) {
      throw new Error("Owner, repository, and issue number are required");
    }

    const payload = {};
    if (newTitle) payload.title = newTitle;
    if (newBody) payload.body = newBody;
    if (state) payload.state = state;

    this.logger.info("Updating GitHub issue", { owner, repo, issueNumber });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}`,
      payload,
      credentials,
      "PATCH",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      issueNumber: response.number,
      title: response.title,
      state: response.state,
      url: response.html_url,
    };
  },

  async closeIssue(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const issueNumber = this.resolveValue(this.getNodeParameter("issueNumber"), item.json);

    if (!owner || !repo || !issueNumber) {
      throw new Error("Owner, repository, and issue number are required");
    }

    this.logger.info("Closing GitHub issue", { owner, repo, issueNumber });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}`,
      { state: "closed" },
      credentials,
      "PATCH",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      issueNumber: response.number,
      state: response.state,
      url: response.html_url,
    };
  },

  async listIssues(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const state = parameter(this, "stateFilter", "open");
    const limit = parameter(this, "limit", 30);

    if (!owner || !repo) {
      throw new Error("Owner and repository are required");
    }

    this.logger.info("Listing GitHub issues", { owner, repo, state, limit });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/issues?state=${state}&per_page=${limit}`,
      null,
      credentials,
      "GET",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      count: response.length,
      issues: response.map(issue => ({
        number: issue.number,
        title: issue.title,
        state: issue.state,
        url: issue.html_url,
        createdAt: issue.created_at,
        updatedAt: issue.updated_at,
      })),
    };
  },

  async addComment(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const issueNumber = this.resolveValue(this.getNodeParameter("issueNumber"), item.json);
    const body = this.resolveValue(this.getNodeParameter("commentBody"), item.json);

    if (!owner || !repo || !issueNumber || !body) {
      throw new Error("Owner, repository, issue number, and comment body are required");
    }

    const payload = { body };

    this.logger.info("Adding comment to GitHub issue", { owner, repo, issueNumber });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}/comments`,
      payload,
      credentials,
      "POST",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      commentId: response.id,
      url: response.html_url,
      body: response.body,
      createdAt: response.created_at,
    };
  },
};
