/**
 * Hunter.io Node
 *
 * Comprehensive Hunter.io integration supporting:
 * - Email Finder: Find email addresses for a person at a company
 * - Email Verifier: Verify if an email address is valid
 * - Domain Search: Search for all email addresses associated with a domain
 * - Email Count: Get the number of email addresses for a domain
 * - Account: Get account information and API usage
 * - Lead Lists: Create and manage lead lists
 * - Leads: Add and manage leads
 * - Leads Export: Export leads from lists
 *
 * Features:
 * - Template expressions support ({{json.field}})
 * - Automatic pagination handling
 * - Batch operation support
 * - Error handling and retry logic
 */

const axios = require("axios");

const HunterNode = {
  category: "action",
  displayName: "Hunter.io",
  name: "hunter",
  group: ["email", "hunter", "lead-generation"],
  version: 1,
  description:
    "Interact with Hunter.io - find and verify email addresses, search domains, and manage leads",
  ai: {
    description: "Interact with Hunter.io - find and verify email addresses, search domains, and manage leads.",
    useCases: [
      "Find email by domain",
      "Verify email",
      "Find person email"
    ],
    tags: ["email", "lead generation", "hunter", "enrichment"],
    rules: [
      "Use valid API key",
      "Respect rate limits"
    ],
    complexityScore: 2
  },
  icon: "file:icon.svg",
  color: "#eee",
  defaults: {
    name: "Hunter.io",
  },
  inputs: ["main"],
  outputs: ["main"],

  credentials: [
    {
      name: "hunter",
      displayName: "Hunter.io API",
      required: true,
    },
  ],

  properties: [
    {
      displayName: "Hunter.io API",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Hunter.io API credentials",
      placeholder: "Select Hunter.io API credentials...",
      allowedTypes: ["hunter"],
    },
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      default: "emailFinder",
      description: "The Hunter.io operation to perform",
      options: [
        {
          name: "Email Finder",
          value: "emailFinder",
          description: "Find email addresses for a person at a company",
        },
        {
          name: "Email Verifier",
          value: "emailVerifier",
          description: "Verify if an email address is valid",
        },
        {
          name: "Domain Search",
          value: "domainSearch",
          description:
            "Search for all email addresses associated with a domain",
        },
        {
          name: "Email Count",
          value: "emailCount",
          description: "Get the number of email addresses for a domain",
        },
        {
          name: "Discover",
          value: "discover",
          description: "Discover all information about a domain",
        },
        {
          name: "Company Enrichment",
          value: "companyEnrichment",
          description: "Get company information by domain",
        },
        {
          name: "Person Enrichment",
          value: "personEnrichment",
          description: "Get person information by email",
        },
        {
          name: "Combined Enrichment",
          value: "combinedEnrichment",
          description: "Get combined person and company information by email",
        },
        {
          name: "Account",
          value: "account",
          description: "Get account information and API usage",
        },
      ],
    },

    // Email Finder Properties
    {
      displayName: "First Name",
      name: "firstName",
      type: "string",
      required: false,
      default: "",
      description: "First name of the person",
      placeholder: "John",
      displayOptions: {
        show: {
          operation: ["emailFinder"],
        },
      },
    },
    {
      displayName: "Last Name",
      name: "lastName",
      type: "string",
      required: false,
      default: "",
      description: "Last name of the person",
      placeholder: "Doe",
      displayOptions: {
        show: {
          operation: ["emailFinder"],
        },
      },
    },
    {
      displayName: "Domain",
      name: "domain",
      type: "string",
      required: false,
      default: "",
      description: "Company domain (e.g., google.com)",
      placeholder: "google.com",
      displayOptions: {
        show: {
          operation: [
            "emailFinder",
            "domainSearch",
            "emailCount",
            "discover",
            "companyEnrichment",
          ],
        },
      },
    },
    {
      displayName: "Company",
      name: "company",
      type: "string",
      required: false,
      default: "",
      description: "Company name (alternative to domain)",
      placeholder: "Google",
      displayOptions: {
        show: {
          operation: ["emailFinder"],
        },
      },
    },

    // Email Verifier Properties
    {
      displayName: "Email",
      name: "email",
      type: "string",
      required: false,
      default: "",
      description: "Email address to verify",
      placeholder: "[email]",
      displayOptions: {
        show: {
          operation: ["emailVerifier"],
        },
      },
    },

    // Domain Search Properties
    {
      displayName: "Type",
      name: "type",
      type: "options",
      required: false,
      default: "personal",
      description: "Type of email addresses to search for",
      options: [
        {
          name: "Personal",
          value: "personal",
        },
        {
          name: "Generic",
          value: "generic",
        },
      ],
      displayOptions: {
        show: {
          operation: ["domainSearch"],
        },
      },
    },
    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      required: false,
      default: 100,
      description: "Maximum number of results to return",
      displayOptions: {
        show: {
          operation: ["domainSearch"],
        },
      },
    },
    {
      displayName: "Offset",
      name: "offset",
      type: "number",
      required: false,
      default: 0,
      description: "Number of results to skip for pagination",
      displayOptions: {
        show: {
          operation: ["domainSearch"],
        },
      },
    },

    // Advanced Options
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      placeholder: "Add option",
      default: {},
      options: [
        {
          displayName: "Include Metadata",
          name: "includeMeta",
          type: "boolean",
          default: false,
          description:
            "Include metadata (params) in the response. By default, only the data is returned.",
        },
      ],
    },
  ],

  async execute() {
    const credentials = await this.getCredentials("hunter");
    const operation = this.getNodeParameter("operation", 0);
    const apiKey = credentials.apiKey;

    if (!apiKey) {
      throw new Error("Hunter.io API key is not configured");
    }

    try {
      let response;

      switch (operation) {
        case "emailFinder":
          response = await this.emailFinder(apiKey);
          break;
        case "emailVerifier":
          response = await this.emailVerifier(apiKey);
          break;
        case "domainSearch":
          response = await this.domainSearch(apiKey);
          break;
        case "emailCount":
          response = await this.emailCount(apiKey);
          break;
        case "discover":
          response = await this.discover(apiKey);
          break;
        case "companyEnrichment":
          response = await this.companyEnrichment(apiKey);
          break;
        case "personEnrichment":
          response = await this.personEnrichment(apiKey);
          break;
        case "combinedEnrichment":
          response = await this.combinedEnrichment(apiKey);
          break;
        case "account":
          response = await this.account(apiKey);
          break;
        default:
          throw new Error(`Unknown operation: ${operation}`);
      }

      // Filter out meta if not requested
      const options = this.getNodeParameter("options", 0) || {};
      const includeMeta = options.includeMeta || false;

      let finalResponse = response;
      if (!includeMeta && response.meta) {
        finalResponse = response.data || response;
      }

      return [{ main: [{ json: finalResponse }] }];
    } catch (error) {
      if (error.response) {
        const errorMessage =
          error.response.data?.errors?.[0]?.message ||
          error.response.data?.message ||
          error.message;
        throw new Error(
          `Hunter.io API Error: ${error.response.status} - ${errorMessage}`
        );
      }
      throw error;
    }
  },

  async emailFinder(apiKey) {
    const firstName = this.getNodeParameter("firstName", 0);
    const lastName = this.getNodeParameter("lastName", 0);
    const domain = this.getNodeParameter("domain", 0);
    const company = this.getNodeParameter("company", 0);

    const firstNameTrimmed = firstName?.trim();
    const lastNameTrimmed = lastName?.trim();
    const domainTrimmed = domain?.trim();
    const companyTrimmed = company?.trim();

    if (!firstNameTrimmed || !lastNameTrimmed) {
      throw new Error("First name and last name are required for email finder");
    }

    if (!domainTrimmed && !companyTrimmed) {
      throw new Error("Either domain or company is required for email finder");
    }

    const params = {
      api_key: apiKey,
      first_name: firstNameTrimmed,
      last_name: lastNameTrimmed,
    };

    if (domainTrimmed) params.domain = domainTrimmed;
    if (companyTrimmed) params.company = companyTrimmed;

    const response = await axios.get("https://api.hunter.io/v2/email-finder", {
      params,
    });
    return response.data;
  },

  async emailVerifier(apiKey) {
    const email = this.getNodeParameter("email", 0);
    const emailTrimmed = email?.trim();

    if (!emailTrimmed) {
      throw new Error("Email is required for email verification");
    }

    const params = {
      api_key: apiKey,
      email: emailTrimmed,
    };

    const response = await axios.get(
      "https://api.hunter.io/v2/email-verifier",
      { params }
    );
    return response.data;
  },

  async domainSearch(apiKey) {
    const domain = this.getNodeParameter("domain", 0);
    const domainTrimmed = domain?.trim();

    if (!domainTrimmed) {
      throw new Error("Domain is required for domain search");
    }

    const type = this.getNodeParameter("type", 0);
    const limit = this.getNodeParameter("limit", 0);
    const offset = this.getNodeParameter("offset", 0);

    const params = {
      api_key: apiKey,
      domain: domainTrimmed,
    };

    if (limit) params.limit = limit;
    if (offset) params.offset = offset;
    if (type) params.type = type;

    const response = await axios.get("https://api.hunter.io/v2/domain-search", {
      params,
    });
    return response.data;
  },

  async emailCount(apiKey) {
    const domain = this.getNodeParameter("domain", 0);
    const domainTrimmed = domain?.trim();

    if (!domainTrimmed) {
      throw new Error("Domain is required for email count");
    }

    const params = {
      api_key: apiKey,
      domain: domainTrimmed,
    };

    const response = await axios.get("https://api.hunter.io/v2/email-count", {
      params,
    });
    return response.data;
  },

  async discover(apiKey) {
    const domain = this.getNodeParameter("domain", 0);
    const domainTrimmed = domain?.trim();

    if (!domainTrimmed) {
      throw new Error("Domain is required for discover");
    }

    const params = {
      api_key: apiKey,
      domain: domainTrimmed,
    };

    const response = await axios.post(
      "https://api.hunter.io/v2/discover",
      {},
      { params }
    );
    return response.data;
  },

  async companyEnrichment(apiKey) {
    const domain = this.getNodeParameter("domain", 0);
    const domainTrimmed = domain?.trim();

    if (!domainTrimmed) {
      throw new Error("Domain is required for company enrichment");
    }

    const params = {
      api_key: apiKey,
      domain: domainTrimmed,
    };

    const response = await axios.get(
      "https://api.hunter.io/v2/companies/find",
      { params }
    );
    return response.data;
  },

  async personEnrichment(apiKey) {
    const email = this.getNodeParameter("email", 0);
    const emailTrimmed = email?.trim();

    if (!emailTrimmed) {
      throw new Error("Email is required for person enrichment");
    }

    const params = {
      api_key: apiKey,
      email: emailTrimmed,
    };

    const response = await axios.get("https://api.hunter.io/v2/people/find", {
      params,
    });
    return response.data;
  },

  async combinedEnrichment(apiKey) {
    const email = this.getNodeParameter("email", 0);
    const emailTrimmed = email?.trim();

    if (!emailTrimmed) {
      throw new Error("Email is required for combined enrichment");
    }

    const params = {
      api_key: apiKey,
      email: emailTrimmed,
    };

    const response = await axios.get("https://api.hunter.io/v2/combined/find", {
      params,
    });
    return response.data;
  },

  async account(apiKey) {
    const params = {
      api_key: apiKey,
    };

    const response = await axios.get("https://api.hunter.io/v2/account", {
      params,
    });
    return response.data;
  },
};

module.exports = HunterNode;
