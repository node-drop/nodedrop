module.exports = {

  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select GitHub credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["github"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      default: "createIssue",
      description: "Operation to perform",
      options: [
        {
          name: "Create Issue",
          value: "createIssue",
          description: "Create a new issue",
        },
        {
          name: "Update Issue",
          value: "updateIssue",
          description: "Update an existing issue",
        },
        {
          name: "Close Issue",
          value: "closeIssue",
          description: "Close an issue",
        },
        {
          name: "Create Pull Request",
          value: "createPR",
          description: "Create a new pull request",
        },
        {
          name: "Update Pull Request",
          value: "updatePR",
          description: "Update a pull request",
        },
        {
          name: "Merge Pull Request",
          value: "mergePR",
          description: "Merge a pull request",
        },
        {
          name: "Create Release",
          value: "createRelease",
          description: "Create a new release",
        },
        {
          name: "List Issues",
          value: "listIssues",
          description: "List issues in a repository",
        },
        {
          name: "List Pull Requests",
          value: "listPRs",
          description: "List pull requests in a repository",
        },
        {
          name: "Add Comment",
          value: "addComment",
          description: "Add a comment to an issue or PR",
        },
        {
          name: "Get Repository",
          value: "getRepository",
          description: "Get repository information",
        },
      ],
    },

    // Common fields
    {
      displayName: "Repository Owner",
      name: "owner",
      type: "expression",
      required: true,
      default: "",
      placeholder: "username or {{json.owner}}",
      description: "GitHub username or organization name",
      displayOptions: {
        show: {
          operation: [
            "createIssue", "updateIssue", "closeIssue",
            "createPR", "updatePR", "mergePR",
            "createRelease", "listIssues", "listPRs",
            "addComment", "getRepository"
          ],
        },
      },
    },
    {
      displayName: "Repository Name",
      name: "repo",
      type: "expression",
      required: true,
      default: "",
      placeholder: "repo-name or {{json.repo}}",
      description: "Repository name",
      displayOptions: {
        show: {
          operation: [
            "createIssue", "updateIssue", "closeIssue",
            "createPR", "updatePR", "mergePR",
            "createRelease", "listIssues", "listPRs",
            "addComment", "getRepository"
          ],
        },
      },
    },

    // Create Issue fields
    {
      displayName: "Title",
      name: "title",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Issue title or {{json.title}}",
      description: "Issue title",
      displayOptions: {
        show: {
          operation: ["createIssue"],
        },
      },
    },
    {
      displayName: "Body",
      name: "body",
      type: "expression",
      default: "",
      placeholder: "Issue description or {{json.body}}",
      description: "Issue description (supports Markdown)",
      displayOptions: {
        show: {
          operation: ["createIssue"],
        },
      },
    },
    {
      displayName: "Labels",
      name: "labels",
      type: "expression",
      default: "",
      placeholder: "bug,enhancement or {{json.labels}}",
      description: "Comma-separated list of labels",
      displayOptions: {
        show: {
          operation: ["createIssue"],
        },
      },
    },
    {
      displayName: "Assignees",
      name: "assignees",
      type: "expression",
      default: "",
      placeholder: "username1,username2 or {{json.assignees}}",
      description: "Comma-separated list of GitHub usernames",
      displayOptions: {
        show: {
          operation: ["createIssue"],
        },
      },
    },

    // Update Issue fields
    {
      displayName: "Issue Number",
      name: "issueNumber",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123 or {{json.issueNumber}}",
      description: "Issue number",
      displayOptions: {
        show: {
          operation: ["updateIssue", "closeIssue", "addComment"],
        },
      },
    },
    {
      displayName: "New Title",
      name: "newTitle",
      type: "expression",
      default: "",
      placeholder: "Updated title or {{json.title}}",
      description: "New issue title",
      displayOptions: {
        show: {
          operation: ["updateIssue"],
        },
      },
    },
    {
      displayName: "New Body",
      name: "newBody",
      type: "expression",
      default: "",
      placeholder: "Updated description or {{json.body}}",
      description: "New issue description",
      displayOptions: {
        show: {
          operation: ["updateIssue"],
        },
      },
    },
    {
      displayName: "State",
      name: "state",
      type: "options",
      default: "open",
      description: "Issue state",
      options: [
        {
          name: "Open",
          value: "open",
        },
        {
          name: "Closed",
          value: "closed",
        },
      ],
      displayOptions: {
        show: {
          operation: ["updateIssue"],
        },
      },
    },

    // Pull Request fields
    {
      displayName: "PR Title",
      name: "prTitle",
      type: "expression",
      required: true,
      default: "",
      placeholder: "PR title or {{json.title}}",
      description: "Pull request title",
      displayOptions: {
        show: {
          operation: ["createPR"],
        },
      },
    },
    {
      displayName: "PR Body",
      name: "prBody",
      type: "expression",
      default: "",
      placeholder: "PR description or {{json.body}}",
      description: "Pull request description",
      displayOptions: {
        show: {
          operation: ["createPR"],
        },
      },
    },
    {
      displayName: "Head Branch",
      name: "headBranch",
      type: "expression",
      required: true,
      default: "",
      placeholder: "feature-branch or {{json.branch}}",
      description: "Source branch name",
      displayOptions: {
        show: {
          operation: ["createPR"],
        },
      },
    },
    {
      displayName: "Base Branch",
      name: "baseBranch",
      type: "expression",
      required: true,
      default: "main",
      placeholder: "main or {{json.baseBranch}}",
      description: "Target branch name",
      displayOptions: {
        show: {
          operation: ["createPR"],
        },
      },
    },
    {
      displayName: "PR Number",
      name: "prNumber",
      type: "expression",
      required: true,
      default: "",
      placeholder: "456 or {{json.prNumber}}",
      description: "Pull request number",
      displayOptions: {
        show: {
          operation: ["updatePR", "mergePR"],
        },
      },
    },
    {
      displayName: "Merge Method",
      name: "mergeMethod",
      type: "options",
      default: "merge",
      description: "How to merge the PR",
      options: [
        {
          name: "Create a Merge Commit",
          value: "merge",
        },
        {
          name: "Squash and Merge",
          value: "squash",
        },
        {
          name: "Rebase and Merge",
          value: "rebase",
        },
      ],
      displayOptions: {
        show: {
          operation: ["mergePR"],
        },
      },
    },

    // Release fields
    {
      displayName: "Tag Name",
      name: "tagName",
      type: "expression",
      required: true,
      default: "",
      placeholder: "v1.0.0 or {{json.version}}",
      description: "Release tag name",
      displayOptions: {
        show: {
          operation: ["createRelease"],
        },
      },
    },
    {
      displayName: "Release Name",
      name: "releaseName",
      type: "expression",
      default: "",
      placeholder: "Version 1.0.0 or {{json.name}}",
      description: "Release name (optional)",
      displayOptions: {
        show: {
          operation: ["createRelease"],
        },
      },
    },
    {
      displayName: "Release Notes",
      name: "releaseNotes",
      type: "expression",
      default: "",
      placeholder: "Release notes or {{json.notes}}",
      description: "Release notes (supports Markdown)",
      displayOptions: {
        show: {
          operation: ["createRelease"],
        },
      },
    },
    {
      displayName: "Is Draft",
      name: "isDraft",
      type: "boolean",
      default: false,
      description: "Mark release as draft",
      displayOptions: {
        show: {
          operation: ["createRelease"],
        },
      },
    },
    {
      displayName: "Is Prerelease",
      name: "isPrerelease",
      type: "boolean",
      default: false,
      description: "Mark release as prerelease",
      displayOptions: {
        show: {
          operation: ["createRelease"],
        },
      },
    },

    // Comment fields
    {
      displayName: "Comment Body",
      name: "commentBody",
      type: "expression",
      required: true,
      default: "",
      placeholder: "Comment text or {{json.comment}}",
      description: "Comment text (supports Markdown)",
      displayOptions: {
        show: {
          operation: ["addComment"],
        },
      },
    },

    // List fields
    {
      displayName: "State Filter",
      name: "stateFilter",
      type: "options",
      default: "open",
      description: "Filter by state",
      options: [
        {
          name: "Open",
          value: "open",
        },
        {
          name: "Closed",
          value: "closed",
        },
        {
          name: "All",
          value: "all",
        },
      ],
      displayOptions: {
        show: {
          operation: ["listIssues", "listPRs"],
        },
      },
    },
    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      default: 30,
      description: "Maximum number of results to return",
      displayOptions: {
        show: {
          operation: ["listIssues", "listPRs"],
        },
      },
    },

    // Options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional configuration options",
      options: [
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
        {
          displayName: "Max Retries",
          name: "maxRetries",
          type: "number",
          default: 3,
          description: "Number of retry attempts for rate limits",
        },
        {
          displayName: "Retry Delay (ms)",
          name: "retryDelay",
          type: "number",
          default: 1000,
          description: "Initial delay between retries (exponential backoff)",
        },
      ],
    },
  ],
};
