const requireFromNodeModules = require("../utils/loadTool");

module.exports = {

  // ============================================
  // TOOL IMPLEMENTATIONS
  // ============================================

  /**
   * Execute Wikipedia tool
   */
  _executeWikipedia: async function(args) {
    try {
      const { WikipediaQueryRun } = requireFromNodeModules('@langchain/community/tools/wikipedia_query_run');

      const topKResults = this.getNodeParameter('topKResults') || 3;
      const maxContentLength = this.getNodeParameter('maxContentLength') || 4000;

      const tool = new WikipediaQueryRun({
        topKResults,
        maxDocContentLength: maxContentLength,
      });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Wikipedia tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute DuckDuckGo tool
   */
  _executeDuckDuckGo: async function(args) {
    try {
      const { DuckDuckGoSearch } = requireFromNodeModules('@langchain/community/tools/duckduckgo_search');

      const maxResults = this.getNodeParameter('maxResults') || 5;

      const tool = new DuckDuckGoSearch({ maxResults });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('DuckDuckGo tool requires @langchain/community and duck-duck-scrape packages. Please install them: npm install @langchain/community duck-duck-scrape');
      }

      // If it's a rate limit error, provide helpful message
      if (error.message && error.message.includes('anomaly')) {
        throw new Error(
          'DuckDuckGo is rate-limiting requests. ' +
          'Note: DuckDuckGo often blocks localhost/development requests. ' +
          'Recommendation: Use Wikipedia tool instead (no rate limits).'
        );
      }

      throw error;
    }
  },

  /**
   * Execute Google Search tool
   */
  _executeGoogleSearch: async function(args) {
    try {
      const credentials = await this.getCredentials('googleSearch');
      if (!credentials || !credentials.apiKey || !credentials.searchEngineId) {
        throw new Error('Google Search requires credentials. Please configure Google Custom Search credentials.');
      }

      const { GoogleCustomSearch } = requireFromNodeModules('@langchain/community/tools/google_custom_search');

      const tool = new GoogleCustomSearch({
        apiKey: credentials.apiKey,
        googleCSEId: credentials.searchEngineId,
      });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Google Search tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute Brave Search tool
   */
  _executeBraveSearch: async function(args) {
    try {
      const credentials = await this.getCredentials('braveSearch');
      if (!credentials || !credentials.apiKey) {
        throw new Error('Brave Search requires credentials. Please configure Brave Search credentials.');
      }

      const { BraveSearch } = requireFromNodeModules('@langchain/community/tools/brave_search');

      const tool = new BraveSearch({ apiKey: credentials.apiKey });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Brave Search tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute Tavily Search tool
   */
  _executeTavilySearch: async function(args) {
    try {
      const credentials = await this.getCredentials('tavilySearch');
      if (!credentials || !credentials.apiKey) {
        throw new Error('Tavily Search requires credentials. Please configure Tavily Search credentials.');
      }

      const { TavilySearchResults } = requireFromNodeModules('@langchain/community/tools/tavily_search');

      const maxResults = this.getNodeParameter('maxResults') || 5;

      const tool = new TavilySearchResults({
        apiKey: credentials.apiKey,
        maxResults,
      });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Tavily Search tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute Wolfram Alpha tool
   */
  _executeWolframAlpha: async function(args) {
    try {
      const credentials = await this.getCredentials('wolframAlpha');
      if (!credentials || !credentials.appId) {
        throw new Error('Wolfram Alpha requires credentials. Please configure Wolfram Alpha credentials.');
      }

      const { WolframAlphaTool } = requireFromNodeModules('@langchain/community/tools/wolframalpha');

      const tool = new WolframAlphaTool({ appid: credentials.appId });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Wolfram Alpha tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute OpenWeatherMap tool
   */
  _executeOpenWeatherMap: async function(args) {
    try {
      const credentials = await this.getCredentials('openWeatherMap');
      if (!credentials || !credentials.apiKey) {
        throw new Error('OpenWeatherMap requires credentials. Please configure OpenWeatherMap credentials.');
      }

      const fetch = require('node-fetch');
      const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(args.location)}&appid=${credentials.apiKey}&units=metric`;

      const response = await fetch(url);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(`OpenWeatherMap API error: ${data.message || 'Unknown error'}`);
      }

      return `Weather in ${data.name}: ${data.weather[0].description}, Temperature: ${data.main.temp}°C, Humidity: ${data.main.humidity}%`;
    } catch (error) {
      throw new Error(`OpenWeatherMap failed: ${error.message}`);
    }
  },

  /**
   * Execute News API tool
   */
  _executeNewsAPI: async function(args) {
    try {
      const credentials = await this.getCredentials('newsApi');
      if (!credentials || !credentials.apiKey) {
        throw new Error('News API requires credentials. Please configure News API credentials.');
      }

      const fetch = require('node-fetch');
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(args.query)}&apiKey=${credentials.apiKey}&pageSize=5`;

      const response = await fetch(url);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(`News API error: ${data.message || 'Unknown error'}`);
      }

      const articles = data.articles.map(article =>
        `${article.title} - ${article.source.name}\n${article.description}\nURL: ${article.url}`
      ).join('\n\n');

      return articles || 'No news articles found.';
    } catch (error) {
      throw new Error(`News API failed: ${error.message}`);
    }
  },

  /**
   * Execute SerpAPI tool
   */
  _executeSerpAPI: async function(args) {
    try {
      const credentials = await this.getCredentials('serpApi');
      if (!credentials || !credentials.apiKey) {
        throw new Error('SerpAPI requires credentials. Please configure SerpAPI credentials.');
      }

      const { SerpAPI } = requireFromNodeModules('@langchain/community/tools/serpapi');

      const maxResults = this.getNodeParameter('maxResults') || 5;

      const tool = new SerpAPI(credentials.apiKey, {
        hl: 'en',
        gl: 'us',
      });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('SerpAPI tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute Arxiv tool
   */
  _executeArxiv: async function(args) {
    try {
      const { ArxivQueryRun } = requireFromNodeModules('@langchain/community/tools/arxiv');

      const maxResults = this.getNodeParameter('maxResults') || 5;

      const tool = new ArxivQueryRun({
        topKResults: maxResults,
        maxDocContentLength: 4000,
      });

      return await tool.call(args.query);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Arxiv tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },
};
