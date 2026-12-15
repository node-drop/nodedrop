/**
 * GitHub API Credentials
 * Used for GitHub operations
 */
const GitHubApiCredentials = {
  name: "githubApi",
  displayName: "GitHub API",
  documentationUrl: "https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/creating-a-personal-access-token",
  testable: true,
  properties: [
    {
      displayName: "Personal Access Token",
      name: "token",
      type: "password",
      default: "",
      required: true,
      placeholder: "ghp_...",
      description: "Your GitHub Personal Access Token",
    },
  ],

  /**
   * Test the GitHub API connection
   */
  async test(data) {
    if (!data.token) {
      return {
        success: false,
        message: "Personal Access Token is required",
      };
    }

    try {
      const response = await fetch("https://api.github.com/user", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${data.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      });

      if (response.ok) {
        const user = await response.json();
        return {
          success: true,
          message: `Connected successfully as ${user.login}`,
        };
      } else if (response.status === 401) {
        return {
          success: false,
          message: "Invalid token. Please check your credentials.",
        };
      } else {
        const errorData = await response.json().catch(() => ({}));
        return {
          success: false,
          message: `Connection failed: ${errorData.message || response.statusText}`,
        };
      }
    } catch (error) {
      return {
        success: false,
        message: `Connection failed: ${error.message || "Unknown error"}`,
      };
    }
  },
};

module.exports = GitHubApiCredentials;
