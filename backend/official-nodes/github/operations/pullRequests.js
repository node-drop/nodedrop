const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  async createPR(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const title = this.resolveValue(this.getNodeParameter("prTitle"), item.json);
    const body = this.resolveValue(parameter(this, "prBody", ""), item.json);
    const head = this.resolveValue(this.getNodeParameter("headBranch"), item.json);
    const base = this.resolveValue(parameter(this, "baseBranch", "main"), item.json);

    if (!owner || !repo || !title || !head || !base) {
      throw new Error("Owner, repository, title, head branch, and base branch are required");
    }

    const payload = {
      title,
      head,
      base,
      body: body || undefined,
    };

    Object.keys(payload).forEach(key => payload[key] === undefined && delete payload[key]);

    this.logger.info("Creating GitHub PR", { owner, repo, title, head, base });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/pulls`,
      payload,
      credentials,
      "POST",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      prNumber: response.number,
      title: response.title,
      url: response.html_url,
      state: response.state,
    };
  },

  async updatePR(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const prNumber = this.resolveValue(this.getNodeParameter("prNumber"), item.json);
    const newTitle = this.resolveValue(parameter(this, "newTitle", ""), item.json);
    const newBody = this.resolveValue(parameter(this, "newBody", ""), item.json);

    if (!owner || !repo || !prNumber) {
      throw new Error("Owner, repository, and PR number are required");
    }

    const payload = {};
    if (newTitle) payload.title = newTitle;
    if (newBody) payload.body = newBody;

    this.logger.info("Updating GitHub PR", { owner, repo, prNumber });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}`,
      payload,
      credentials,
      "PATCH",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      prNumber: response.number,
      title: response.title,
      state: response.state,
      url: response.html_url,
    };
  },

  async mergePR(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const prNumber = this.resolveValue(this.getNodeParameter("prNumber"), item.json);
    const mergeMethod = parameter(this, "mergeMethod", "merge");

    if (!owner || !repo || !prNumber) {
      throw new Error("Owner, repository, and PR number are required");
    }

    const payload = {
      merge_method: mergeMethod,
    };

    this.logger.info("Merging GitHub PR", { owner, repo, prNumber, mergeMethod });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/merge`,
      payload,
      credentials,
      "PUT",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      merged: response.merged,
      message: response.message,
      sha: response.sha,
    };
  },

  async listPRs(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const state = parameter(this, "stateFilter", "open");
    const limit = parameter(this, "limit", 30);

    if (!owner || !repo) {
      throw new Error("Owner and repository are required");
    }

    this.logger.info("Listing GitHub PRs", { owner, repo, state, limit });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/pulls?state=${state}&per_page=${limit}`,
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
      pullRequests: response.map(pr => ({
        number: pr.number,
        title: pr.title,
        state: pr.state,
        url: pr.html_url,
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
      })),
    };
  },
};
