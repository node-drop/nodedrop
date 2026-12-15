const path = require('path');

module.exports = {

  /**
   * Get tool definition for AI Agent
   * This is called by the AI Agent to understand what the tool does
   */
  getDefinition() {
    const tool = this.getNodeParameter('tool');

    // Tool definitions mapped from LangChain
    const definitions = {
      // Search & Research
      'wikipedia': {
        name: 'wikipedia',
        description: 'Search Wikipedia for information about a topic. Useful for getting factual information about people, places, companies, historical events, and more. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query for Wikipedia',
            },
          },
          required: ['query'],
        },
      },
      'duckduckgo': {
        name: 'duckduckgo_search',
        description: 'Search DuckDuckGo for current information on the internet. Useful for finding recent news, current events, or up-to-date information. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query',
            },
          },
          required: ['query'],
        },
      },
      'google-search': {
        name: 'google_search',
        description: 'Search Google for current information. Useful for finding the most relevant and up-to-date information on any topic. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query',
            },
          },
          required: ['query'],
        },
      },
      'brave-search': {
        name: 'brave_search',
        description: 'Search Brave for current information with privacy focus. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query',
            },
          },
          required: ['query'],
        },
      },
      'tavily-search': {
        name: 'tavily_search',
        description: 'AI-optimized search engine for getting accurate and relevant information. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query',
            },
          },
          required: ['query'],
        },
      },
      'serpapi': {
        name: 'serpapi_search',
        description: 'Search Google via SerpAPI. Works reliably on localhost. Useful for current information and web search. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query',
            },
          },
          required: ['query'],
        },
      },
      'arxiv': {
        name: 'arxiv_search',
        description: 'Search academic papers on Arxiv. Useful for finding research papers, scientific articles, and academic publications. Input should be a search query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query for academic papers',
            },
          },
          required: ['query'],
        },
      },

      // Math & Computation
      'calculator': {
        name: 'calculator',
        description: 'Perform mathematical calculations. Useful for arithmetic, algebra, and basic math operations. Input should be a mathematical expression like "2 + 2" or "sqrt(16)".',
        parameters: {
          type: 'object',
          properties: {
            expression: {
              type: 'string',
              description: 'The mathematical expression to evaluate',
            },
          },
          required: ['expression'],
        },
      },
      'wolfram-alpha': {
        name: 'wolfram_alpha',
        description: 'Computational knowledge engine for complex math, science, and factual queries. Can solve equations, perform unit conversions, analyze data, and answer factual questions. Input should be a query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The computational query',
            },
          },
          required: ['query'],
        },
      },

      // Weather & News
      'openweathermap': {
        name: 'get_weather',
        description: 'Get current weather information for a location. Input should be a city name or location.',
        parameters: {
          type: 'object',
          properties: {
            location: {
              type: 'string',
              description: 'The city or location to get weather for',
            },
          },
          required: ['location'],
        },
      },
      'news-api': {
        name: 'get_news',
        description: 'Get recent news articles about a topic. Input should be a search query or topic.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The news topic or search query',
            },
          },
          required: ['query'],
        },
      },

      // Web & APIs
      'web-browser': {
        name: 'web_browser',
        description: 'Browse a web page and extract its content. Useful for reading articles, documentation, or any web content. Input should be a URL.',
        parameters: {
          type: 'object',
          properties: {
            url: {
              type: 'string',
              description: 'The URL to browse',
            },
          },
          required: ['url'],
        },
      },
      'requests-get': {
        name: 'http_get',
        description: 'Make an HTTP GET request to a URL. Input should be a URL.',
        parameters: {
          type: 'object',
          properties: {
            url: {
              type: 'string',
              description: 'The URL to request',
            },
          },
          required: ['url'],
        },
      },
      'requests-post': {
        name: 'http_post',
        description: 'Make an HTTP POST request to a URL with data. Input should include url and data.',
        parameters: {
          type: 'object',
          properties: {
            url: {
              type: 'string',
              description: 'The URL to request',
            },
            data: {
              type: 'object',
              description: 'The data to send in the POST request',
            },
          },
          required: ['url', 'data'],
        },
      },

      // Developer Tools
      'shell': {
        name: 'shell_command',
        description: 'Execute shell commands. Use with caution. Useful for system operations, file management, and running scripts. Input should be a shell command.',
        parameters: {
          type: 'object',
          properties: {
            command: {
              type: 'string',
              description: 'The shell command to execute',
            },
          },
          required: ['command'],
        },
      },
      'python-repl': {
        name: 'python_repl',
        description: 'Execute Python code. Useful for calculations, data processing, and running Python scripts. Input should be valid Python code.',
        parameters: {
          type: 'object',
          properties: {
            code: {
              type: 'string',
              description: 'The Python code to execute',
            },
          },
          required: ['code'],
        },
      },
      'sql-database': {
        name: 'sql_query',
        description: 'Query SQL databases. Useful for retrieving data from databases. Input should be a SQL query.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The SQL query to execute',
            },
          },
          required: ['query'],
        },
      },

      // Productivity Tools
      'github': {
        name: 'github_operation',
        description: 'Perform GitHub operations like searching repositories, getting issues, creating issues, etc. Input should specify the operation and parameters.',
        parameters: {
          type: 'object',
          properties: {
            operation: {
              type: 'string',
              description: 'The operation to perform (search_repos, get_issue, create_issue, etc.)',
            },
            params: {
              type: 'object',
              description: 'Parameters for the operation',
            },
          },
          required: ['operation', 'params'],
        },
      },
      'slack': {
        name: 'send_slack_message',
        description: 'Send messages to Slack. Useful for notifications and team communication. Input should be the message text.',
        parameters: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              description: 'The message to send to Slack',
            },
          },
          required: ['message'],
        },
      },
      'notion': {
        name: 'notion_operation',
        description: 'Perform Notion operations like creating pages, updating databases, searching content. Input should specify the operation and parameters.',
        parameters: {
          type: 'object',
          properties: {
            operation: {
              type: 'string',
              description: 'The operation to perform (create_page, update_page, search, etc.)',
            },
            params: {
              type: 'object',
              description: 'Parameters for the operation',
            },
          },
          required: ['operation', 'params'],
        },
      },
      'google-sheets': {
        name: 'google_sheets_operation',
        description: 'Perform Google Sheets operations like reading data, writing data, updating cells. Input should specify the operation and parameters.',
        parameters: {
          type: 'object',
          properties: {
            operation: {
              type: 'string',
              description: 'The operation to perform (read, write, update, etc.)',
            },
            params: {
              type: 'object',
              description: 'Parameters for the operation',
            },
          },
          required: ['operation', 'params'],
        },
      },

      // Document Processing
      'pdf-loader': {
        name: 'load_pdf',
        description: 'Read and extract text from PDF files. Useful for processing documents. Input should be the file path.',
        parameters: {
          type: 'object',
          properties: {
            file_path: {
              type: 'string',
              description: 'Path to the PDF file',
            },
          },
          required: ['file_path'],
        },
      },

      // Utilities
      'datetime': {
        name: 'get_current_datetime',
        description: 'Get the current date and time. Useful when you need to know what time it is or what day it is. No input required.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
      'json-parser': {
        name: 'parse_json',
        description: 'Parse and validate JSON data. Input should be a JSON string.',
        parameters: {
          type: 'object',
          properties: {
            json_string: {
              type: 'string',
              description: 'The JSON string to parse',
            },
          },
          required: ['json_string'],
        },
      },
      'uuid': {
        name: 'generate_uuid',
        description: 'Generate a random UUID. No input required.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    };

    return definitions[tool] || definitions['wikipedia'];
  },
};
