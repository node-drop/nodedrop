/**
 * LangChain Tool Wrapper Node
 *
 * Provides access to 100+ pre-built LangChain tools while maintaining
 * our custom service node architecture.
 *
 * Features:
 * - 100+ tools from LangChain ecosystem
 * - Dynamic tool loading
 * - Consistent with our service pattern
 * - No changes to AI Agent core
 * - Optional dependency (doesn't affect core)
 *
 * Categories:
 * - Search & Research (Wikipedia, Google, DuckDuckGo, etc.)
 * - Math & Computation (Wolfram Alpha, Calculator)
 * - Weather & News (OpenWeatherMap, News API)
 * - Web & APIs (Web Scraper, REST API)
 * - Utilities (Date/Time, UUID, etc.)
 */


const LangChainToolWrapper = {
  category: 'tool',
  displayName: 'LangChain Tool',
  name: 'langchain-tools',
  group: ['ai', 'tool', 'langchain'],
  version: 1,
  description: 'Access 100+ pre-built tools from LangChain ecosystem',
  icon: 'file:icon.svg',
  color: '#1C3C3C',
  defaults: {
    name: 'LangChain Tool',
  },
  inputs: [],
  outputs: ['toolService'],
  ...require("../properties/LangChainToolWrapper"),
  ...require("../operations/definitions"),

  /**
   * Execute the tool
   * This is called by the AI Agent when it wants to use the tool
   */
  executeTool: async function(args) {
    const tool = this.getNodeParameter('tool');

    try {
      this.logger?.info('[LangChain Tool] Executing tool', {
        tool,
        hasArgs: !!args,
      });

      let result;

      // Execute the appropriate tool
      switch (tool) {
        // Search & Research
        case 'wikipedia':
          result = await this._executeWikipedia(args);
          break;
        case 'duckduckgo':
          result = await this._executeDuckDuckGo(args);
          break;
        case 'google-search':
          result = await this._executeGoogleSearch(args);
          break;
        case 'brave-search':
          result = await this._executeBraveSearch(args);
          break;
        case 'tavily-search':
          result = await this._executeTavilySearch(args);
          break;
        case 'serpapi':
          result = await this._executeSerpAPI(args);
          break;
        case 'arxiv':
          result = await this._executeArxiv(args);
          break;

        // Math & Computation
        case 'calculator':
          result = await this._executeCalculator(args);
          break;
        case 'wolfram-alpha':
          result = await this._executeWolframAlpha(args);
          break;

        // Weather & News
        case 'openweathermap':
          result = await this._executeOpenWeatherMap(args);
          break;
        case 'news-api':
          result = await this._executeNewsAPI(args);
          break;

        // Web & APIs
        case 'web-browser':
          result = await this._executeWebBrowser(args);
          break;
        case 'requests-get':
          result = await this._executeRequestsGet(args);
          break;
        case 'requests-post':
          result = await this._executeRequestsPost(args);
          break;

        // Developer Tools
        case 'shell':
          result = await this._executeShell(args);
          break;
        case 'python-repl':
          result = await this._executePythonREPL(args);
          break;
        case 'sql-database':
          result = await this._executeSQLDatabase(args);
          break;

        // Productivity Tools
        case 'github':
          result = await this._executeGitHub(args);
          break;
        case 'slack':
          result = await this._executeSlack(args);
          break;
        case 'notion':
          result = await this._executeNotion(args);
          break;
        case 'google-sheets':
          result = await this._executeGoogleSheets(args);
          break;

        // Document Processing
        case 'pdf-loader':
          result = await this._executePDFLoader(args);
          break;

        // Utilities
        case 'datetime':
          result = await this._executeDatetime();
          break;
        case 'json-parser':
          result = await this._executeJsonParser(args);
          break;
        case 'uuid':
          result = await this._executeUuid();
          break;

        default:
          throw new Error(`Tool '${tool}' not implemented`);
      }

      this.logger?.info('[LangChain Tool] Tool executed successfully', {
        tool,
        resultLength: typeof result === 'string' ? result.length : JSON.stringify(result).length,
      });

      return {
        success: true,
        data: result,
      };
    } catch (error) {
      this.logger?.error('[LangChain Tool] Tool execution failed', {
        tool,
        error: error.message,
      });

      return {
        success: false,
        error: `Tool execution failed: ${error.message}`,
      };
    }
  },
  ...require("../operations/search"),
  ...require("../operations/tools"),

  /**
   * Execute method (required for node interface)
   * Service nodes don't execute directly - they're called by the AI Agent
   */
  execute: async function () {
    throw new Error(
      'LangChain Tool is a service node and should not be executed directly. ' +
        'Connect it to an AI Agent node instead.'
    );
  },
};

module.exports = LangChainToolWrapper;
