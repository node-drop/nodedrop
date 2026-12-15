const { parameter } = require("@nodedrop/node-sdk");

module.exports = {

  async createRelease(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);
    const tagName = this.resolveValue(this.getNodeParameter("tagName"), item.json);
    const releaseName = this.resolveValue(parameter(this, "releaseName", ""), item.json);
    const releaseNotes = this.resolveValue(parameter(this, "releaseNotes", ""), item.json);
    const isDraft = parameter(this, "isDraft", false);
    const isPrerelease = parameter(this, "isPrerelease", false);

    if (!owner || !repo || !tagName) {
      throw new Error("Owner, repository, and tag name are required");
    }

    const payload = {
      tag_name: tagName,
      name: releaseName || tagName,
      body: releaseNotes || undefined,
      draft: isDraft,
      prerelease: isPrerelease,
    };

    Object.keys(payload).forEach(key => payload[key] === undefined && delete payload[key]);

    this.logger.info("Creating GitHub release", { owner, repo, tagName });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}/releases`,
      payload,
      credentials,
      "POST",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      releaseId: response.id,
      tagName: response.tag_name,
      name: response.name,
      url: response.html_url,
      draft: response.draft,
      prerelease: response.prerelease,
    };
  },

  async getRepository(item, credentials, timeout, maxRetries, retryDelay) {
    const owner = this.resolveValue(this.getNodeParameter("owner"), item.json);
    const repo = this.resolveValue(this.getNodeParameter("repo"), item.json);

    if (!owner || !repo) {
      throw new Error("Owner and repository are required");
    }

    this.logger.info("Getting GitHub repository info", { owner, repo });

    const response = await this.makeGitHubRequest(
      `https://api.github.com/repos/${owner}/${repo}`,
      null,
      credentials,
      "GET",
      timeout,
      maxRetries,
      retryDelay
    );

    return {
      success: true,
      name: response.name,
      fullName: response.full_name,
      description: response.description,
      url: response.html_url,
      stars: response.stargazers_count,
      forks: response.forks_count,
      openIssues: response.open_issues_count,
      language: response.language,
      isPrivate: response.private,
      createdAt: response.created_at,
      updatedAt: response.updated_at,
    };
  },
};
