const path = require('path');

module.exports = {
  properties: [
    {
      displayName: 'Tool Category',
      name: 'category',
      type: 'options',
      default: 'search',
      required: true,
      options: [
        {
          name: 'Search & Research',
          value: 'search',
          description: 'Wikipedia, DuckDuckGo, Google Search, Arxiv, etc.',
        },
        {
          name: 'Math & Computation',
          value: 'math',
          description: 'Wolfram Alpha, Calculator, etc.',
        },
        {
          name: 'Weather & News',
          value: 'weather',
          description: 'Weather data, news articles, etc.',
        },
        {
          name: 'Web & APIs',
          value: 'web',
          description: 'Web scraping, REST APIs, etc.',
        },
        {
          name: 'Developer Tools',
          value: 'developer',
          description: 'Shell, Python REPL, SQL Database, etc.',
        },
        {
          name: 'Productivity',
          value: 'productivity',
          description: 'Notion, Google Sheets, Slack, GitHub, etc.',
        },
        {
          name: 'Document Processing',
          value: 'documents',
          description: 'PDF Loader, etc.',
        },
        {
          name: 'Utilities',
          value: 'utilities',
          description: 'Date/Time, UUID, JSON, etc.',
        },
      ],
      description: 'Category of tool to use',
    },

    // ============================================
    // SEARCH & RESEARCH TOOLS
    // ============================================
    {
      displayName: 'Search Tool',
      name: 'tool',
      type: 'options',
      default: 'wikipedia',
      required: true,
      displayOptions: {
        show: {
          category: ['search'],
        },
      },
      options: [
        {
          name: 'Wikipedia',
          value: 'wikipedia',
          description: 'Search Wikipedia for information (no API key needed)',
        },
        {
          name: 'DuckDuckGo Search',
          value: 'duckduckgo',
          description: 'Search DuckDuckGo (no API key needed)',
        },
        {
          name: 'Google Search',
          value: 'google-search',
          description: 'Search Google (requires API key)',
        },
        {
          name: 'Brave Search',
          value: 'brave-search',
          description: 'Search Brave (requires API key)',
        },
        {
          name: 'Tavily Search',
          value: 'tavily-search',
          description: 'AI-optimized search (requires API key)',
        },
        {
          name: 'SerpAPI',
          value: 'serpapi',
          description: 'Google search via SerpAPI (requires API key, works on localhost)',
        },
        {
          name: 'Arxiv',
          value: 'arxiv',
          description: 'Search academic papers on Arxiv (no API key needed)',
        },
      ],
      description: 'The search tool to use',
    },

    // ============================================
    // MATH & COMPUTATION TOOLS
    // ============================================
    {
      displayName: 'Math Tool',
      name: 'tool',
      type: 'options',
      default: 'calculator',
      required: true,
      displayOptions: {
        show: {
          category: ['math'],
        },
      },
      options: [
        {
          name: 'Calculator',
          value: 'calculator',
          description: 'Basic calculator (no API key needed)',
        },
        {
          name: 'Wolfram Alpha',
          value: 'wolfram-alpha',
          description: 'Computational knowledge engine (requires API key)',
        },
      ],
      description: 'The math tool to use',
    },

    // ============================================
    // WEATHER & NEWS TOOLS
    // ============================================
    {
      displayName: 'Weather/News Tool',
      name: 'tool',
      type: 'options',
      default: 'openweathermap',
      required: true,
      displayOptions: {
        show: {
          category: ['weather'],
        },
      },
      options: [
        {
          name: 'OpenWeatherMap',
          value: 'openweathermap',
          description: 'Get weather data (requires API key)',
        },
        {
          name: 'News API',
          value: 'news-api',
          description: 'Get news articles (requires API key)',
        },
      ],
      description: 'The weather/news tool to use',
    },

    // ============================================
    // WEB & API TOOLS
    // ============================================
    {
      displayName: 'Web Tool',
      name: 'tool',
      type: 'options',
      default: 'web-browser',
      required: true,
      displayOptions: {
        show: {
          category: ['web'],
        },
      },
      options: [
        {
          name: 'Web Browser',
          value: 'web-browser',
          description: 'Browse and extract content from web pages',
        },
        {
          name: 'Requests GET',
          value: 'requests-get',
          description: 'Make HTTP GET requests',
        },
        {
          name: 'Requests POST',
          value: 'requests-post',
          description: 'Make HTTP POST requests',
        },
      ],
      description: 'The web tool to use',
    },

    // ============================================
    // DEVELOPER TOOLS
    // ============================================
    {
      displayName: 'Developer Tool',
      name: 'tool',
      type: 'options',
      default: 'shell',
      required: true,
      displayOptions: {
        show: {
          category: ['developer'],
        },
      },
      options: [
        {
          name: 'Shell',
          value: 'shell',
          description: 'Execute shell commands (use with caution)',
        },
        {
          name: 'Python REPL',
          value: 'python-repl',
          description: 'Execute Python code',
        },
        {
          name: 'SQL Database',
          value: 'sql-database',
          description: 'Query SQL databases (requires connection string)',
        },
      ],
      description: 'The developer tool to use',
    },

    // ============================================
    // PRODUCTIVITY TOOLS
    // ============================================
    {
      displayName: 'Productivity Tool',
      name: 'tool',
      type: 'options',
      default: 'github',
      required: true,
      displayOptions: {
        show: {
          category: ['productivity'],
        },
      },
      options: [
        {
          name: 'GitHub',
          value: 'github',
          description: 'GitHub operations (requires API token)',
        },
        {
          name: 'Slack',
          value: 'slack',
          description: 'Send Slack messages (requires webhook URL)',
        },
        {
          name: 'Notion',
          value: 'notion',
          description: 'Notion operations (requires API key)',
        },
        {
          name: 'Google Sheets',
          value: 'google-sheets',
          description: 'Google Sheets operations (requires credentials)',
        },
      ],
      description: 'The productivity tool to use',
    },

    // ============================================
    // DOCUMENT PROCESSING TOOLS
    // ============================================
    {
      displayName: 'Document Tool',
      name: 'tool',
      type: 'options',
      default: 'pdf-loader',
      required: true,
      displayOptions: {
        show: {
          category: ['documents'],
        },
      },
      options: [
        {
          name: 'PDF Loader',
          value: 'pdf-loader',
          description: 'Read and extract text from PDF files',
        },
      ],
      description: 'The document tool to use',
    },

    // ============================================
    // UTILITY TOOLS
    // ============================================
    {
      displayName: 'Utility Tool',
      name: 'tool',
      type: 'options',
      default: 'datetime',
      required: true,
      displayOptions: {
        show: {
          category: ['utilities'],
        },
      },
      options: [
        {
          name: 'Date/Time',
          value: 'datetime',
          description: 'Get current date and time',
        },
        {
          name: 'JSON Parser',
          value: 'json-parser',
          description: 'Parse and validate JSON',
        },
        {
          name: 'UUID Generator',
          value: 'uuid',
          description: 'Generate UUIDs',
        },
      ],
      description: 'The utility tool to use',
    },

    // ============================================
    // TOOL-SPECIFIC OPTIONS
    // ============================================
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['serpapi'],
        },
      },
      description: 'SerpAPI credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['serpApi'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['github'],
        },
      },
      description: 'GitHub API credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['githubApi'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['slack'],
        },
      },
      description: 'Slack webhook credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['slackWebhook'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['notion'],
        },
      },
      description: 'Notion API credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['notionApi'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['google-sheets'],
        },
      },
      description: 'Google Sheets credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['googleSheets'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['sql-database'],
        },
      },
      description: 'SQL Database credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['sqlDatabase'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['google-search'],
        },
      },
      description: 'Google Custom Search credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['googleSearch'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['brave-search'],
        },
      },
      description: 'Brave Search credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['braveSearch'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['tavily-search'],
        },
      },
      description: 'Tavily Search credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['tavilySearch'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['wolfram-alpha'],
        },
      },
      description: 'Wolfram Alpha credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['wolframAlpha'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['openweathermap'],
        },
      },
      description: 'OpenWeatherMap credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['openWeatherMap'],
    },
    {
      displayName: 'Credentials',
      name: 'credentials',
      type: 'credential',
      required: false,
      default: '',
      displayOptions: {
        show: {
          tool: ['news-api'],
        },
      },
      description: 'News API credentials',
      placeholder: 'Select credentials...',
      allowedTypes: ['newsApi'],
    },
    {
      displayName: 'File Path',
      name: 'filePath',
      type: 'string',
      default: '',
      required: false,
      displayOptions: {
        show: {
          tool: ['pdf-loader'],
        },
      },
      description: 'Path to the PDF file to load',
      placeholder: '/path/to/file.pdf',
    },
    {
      displayName: 'Max Results',
      name: 'maxResults',
      type: 'number',
      default: 5,
      required: false,
      displayOptions: {
        show: {
          tool: ['duckduckgo', 'google-search', 'brave-search', 'tavily-search', 'serpapi', 'arxiv'],
        },
      },
      description: 'Maximum number of search results to return',
      typeOptions: {
        minValue: 1,
        maxValue: 20,
      },
    },
    {
      displayName: 'Top K Results',
      name: 'topKResults',
      type: 'number',
      default: 3,
      required: false,
      displayOptions: {
        show: {
          tool: ['wikipedia'],
        },
      },
      description: 'Number of Wikipedia articles to return',
      typeOptions: {
        minValue: 1,
        maxValue: 10,
      },
    },
    {
      displayName: 'Max Content Length',
      name: 'maxContentLength',
      type: 'number',
      default: 4000,
      required: false,
      displayOptions: {
        show: {
          tool: ['wikipedia'],
        },
      },
      description: 'Maximum content length per article',
      typeOptions: {
        minValue: 500,
        maxValue: 10000,
      },
    },
  ],
};
