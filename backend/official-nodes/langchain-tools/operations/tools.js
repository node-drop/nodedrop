const path = require('path');
const requireFromNodeModules = require("../utils/loadTool");

module.exports = {

  /**
   * Execute Calculator tool
   */
  _executeCalculator: async function(args) {
    try {
      const { Calculator } = requireFromNodeModules('@langchain/community/tools/calculator');

      const tool = new Calculator();

      return await tool.call(args.expression);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Calculator tool requires @langchain/community package. Please install it: npm install @langchain/community');
      }
      throw error;
    }
  },

  /**
   * Execute Web Browser tool
   */
  _executeWebBrowser: async function(args) {
    const fetch = require('node-fetch');

    const response = await fetch(args.url);
    const html = await response.text();

    // Simple text extraction (remove HTML tags)
    const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

    // Limit to first 5000 characters
    return text.substring(0, 5000);
  },

  /**
   * Execute HTTP GET tool
   */
  _executeRequestsGet: async function(args) {
    const fetch = require('node-fetch');

    const response = await fetch(args.url);
    const data = await response.text();

    return data;
  },

  /**
   * Execute HTTP POST tool
   */
  _executeRequestsPost: async function(args) {
    const fetch = require('node-fetch');

    const response = await fetch(args.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args.data),
    });

    const data = await response.text();

    return data;
  },

  /**
   * Execute Datetime tool
   */
  _executeDatetime: async function() {
    const now = new Date();
    return `Current date and time: ${now.toISOString()}\nTimestamp: ${now.getTime()}`;
  },

  /**
   * Execute JSON Parser tool
   */
  _executeJsonParser: async function(args) {
    try {
      const parsed = JSON.parse(args.json_string);
      return JSON.stringify(parsed, null, 2);
    } catch (error) {
      throw new Error(`Invalid JSON: ${error.message}`);
    }
  },

  /**
   * Execute UUID tool
   */
  _executeUuid: async function() {
    const { randomUUID } = require('crypto');
    return randomUUID();
  },

  /**
   * Execute Shell tool
   */
  _executeShell: async function(args) {
    try {
      const { exec } = require('child_process');
      const { promisify } = require('util');
      const execAsync = promisify(exec);

      this.logger?.warn('[Shell Tool] Executing shell command', {
        command: args.command,
      });

      const { stdout, stderr } = await execAsync(args.command, {
        timeout: 30000, // 30 second timeout
        maxBuffer: 1024 * 1024, // 1MB buffer
      });

      if (stderr) {
        this.logger?.warn('[Shell Tool] Command produced stderr', { stderr });
      }

      return stdout || stderr || 'Command executed successfully (no output)';
    } catch (error) {
      throw new Error(`Shell command failed: ${error.message}`);
    }
  },

  /**
   * Execute Python REPL tool
   */
  _executePythonREPL: async function(args) {
    try {
      const { PythonShell } = requireFromNodeModules('python-shell');

      const result = await PythonShell.runString(args.code, {
        mode: 'text',
        pythonOptions: ['-u'],
      });

      return result.join('\n');
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        // Fallback to simple exec
        const { exec } = require('child_process');
        const { promisify } = require('util');
        const execAsync = promisify(exec);

        try {
          const { stdout, stderr } = await execAsync(`python -c "${args.code.replace(/"/g, '\\"')}"`, {
            timeout: 30000,
          });

          return stdout || stderr || 'Code executed successfully';
        } catch (execError) {
          throw new Error(`Python execution failed: ${execError.message}`);
        }
      }
      throw error;
    }
  },

  /**
   * Execute SQL Database tool
   */
  _executeSQLDatabase: async function(args) {
    try {
      const credentials = await this.getCredentials('sqlDatabase');
      if (!credentials || !credentials.connectionString) {
        throw new Error('SQL Database requires credentials. Please configure SQL Database credentials.');
      }

      const { SqlDatabase } = requireFromNodeModules('@langchain/community/tools/sql');
      const { DataSource } = requireFromNodeModules('typeorm');

      // Parse connection string to determine database type
      const dbType = credentials.connectionString.split(':')[0];

      const dataSource = new DataSource({
        type: dbType,
        url: credentials.connectionString,
      });

      await dataSource.initialize();

      const db = await SqlDatabase.fromDataSourceParams({
        appDataSource: dataSource,
      });

      const result = await db.run(args.query);

      await dataSource.destroy();

      return result;
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('SQL Database tool requires @langchain/community and typeorm packages. Please install them: npm install @langchain/community typeorm');
      }
      throw new Error(`SQL query failed: ${error.message}`);
    }
  },

  /**
   * Execute GitHub tool
   */
  _executeGitHub: async function(args) {
    try {
      const credentials = await this.getCredentials('githubApi');
      if (!credentials || !credentials.token) {
        throw new Error('GitHub requires credentials. Please configure GitHub API credentials.');
      }

      const { Octokit } = requireFromNodeModules('@octokit/rest');

      const octokit = new Octokit({
        auth: credentials.token,
      });

      const { operation, params } = args;

      let result;

      switch (operation) {
        case 'search_repos':
          result = await octokit.search.repos({ q: params.query });
          break;
        case 'get_issue':
          result = await octokit.issues.get({
            owner: params.owner,
            repo: params.repo,
            issue_number: params.issue_number,
          });
          break;
        case 'create_issue':
          result = await octokit.issues.create({
            owner: params.owner,
            repo: params.repo,
            title: params.title,
            body: params.body,
          });
          break;
        case 'list_issues':
          result = await octokit.issues.listForRepo({
            owner: params.owner,
            repo: params.repo,
          });
          break;
        default:
          throw new Error(`Unknown GitHub operation: ${operation}`);
      }

      return JSON.stringify(result.data, null, 2);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('GitHub tool requires @octokit/rest package. Please install it: npm install @octokit/rest');
      }
      throw new Error(`GitHub operation failed: ${error.message}`);
    }
  },

  /**
   * Execute Slack tool
   */
  _executeSlack: async function(args) {
    try {
      const credentials = await this.getCredentials('slackWebhook');
      if (!credentials || !credentials.webhookUrl) {
        throw new Error('Slack requires credentials. Please configure Slack Webhook credentials.');
      }

      const fetch = require('node-fetch');

      const response = await fetch(credentials.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: args.message,
        }),
      });

      if (!response.ok) {
        throw new Error(`Slack API error: ${response.statusText}`);
      }

      return 'Message sent to Slack successfully';
    } catch (error) {
      throw new Error(`Slack message failed: ${error.message}`);
    }
  },

  /**
   * Execute Notion tool
   */
  _executeNotion: async function(args) {
    try {
      const credentials = await this.getCredentials('notionApi');
      if (!credentials || !credentials.token) {
        throw new Error('Notion requires credentials. Please configure Notion API credentials.');
      }

      const { Client } = requireFromNodeModules('@notionhq/client');

      const notion = new Client({ auth: credentials.token });

      const { operation, params } = args;

      let result;

      switch (operation) {
        case 'search':
          result = await notion.search({
            query: params.query,
          });
          break;
        case 'create_page':
          result = await notion.pages.create({
            parent: { database_id: params.database_id },
            properties: params.properties,
          });
          break;
        case 'update_page':
          result = await notion.pages.update({
            page_id: params.page_id,
            properties: params.properties,
          });
          break;
        case 'get_page':
          result = await notion.pages.retrieve({
            page_id: params.page_id,
          });
          break;
        default:
          throw new Error(`Unknown Notion operation: ${operation}`);
      }

      return JSON.stringify(result, null, 2);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Notion tool requires @notionhq/client package. Please install it: npm install @notionhq/client');
      }
      throw new Error(`Notion operation failed: ${error.message}`);
    }
  },

  /**
   * Execute Google Sheets tool
   */
  _executeGoogleSheets: async function(args) {
    try {
      const credentials = await this.getCredentials('googleSheets');
      if (!credentials || !credentials.serviceAccountJson) {
        throw new Error('Google Sheets requires credentials. Please configure Google Sheets credentials.');
      }

      const { google } = requireFromNodeModules('googleapis');

      const serviceAccount = JSON.parse(credentials.serviceAccountJson);

      const auth = new google.auth.GoogleAuth({
        credentials: serviceAccount,
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });

      const sheets = google.sheets({ version: 'v4', auth });

      const { operation, params } = args;

      let result;

      switch (operation) {
        case 'read':
          result = await sheets.spreadsheets.values.get({
            spreadsheetId: params.spreadsheet_id,
            range: params.range,
          });
          break;
        case 'write':
          result = await sheets.spreadsheets.values.update({
            spreadsheetId: params.spreadsheet_id,
            range: params.range,
            valueInputOption: 'RAW',
            resource: {
              values: params.values,
            },
          });
          break;
        case 'append':
          result = await sheets.spreadsheets.values.append({
            spreadsheetId: params.spreadsheet_id,
            range: params.range,
            valueInputOption: 'RAW',
            resource: {
              values: params.values,
            },
          });
          break;
        default:
          throw new Error(`Unknown Google Sheets operation: ${operation}`);
      }

      return JSON.stringify(result.data, null, 2);
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('Google Sheets tool requires googleapis package. Please install it: npm install googleapis');
      }
      throw new Error(`Google Sheets operation failed: ${error.message}`);
    }
  },

  /**
   * Execute PDF Loader tool
   */
  _executePDFLoader: async function(args) {
    const filePath = args.file_path || this.getNodeParameter('filePath');

    if (!filePath) {
      throw new Error('PDF Loader requires a file path. Please provide one.');
    }

    try {
      const { PDFLoader } = requireFromNodeModules('langchain/document_loaders/fs/pdf');

      const loader = new PDFLoader(filePath);

      const docs = await loader.load();

      // Combine all pages into one text
      const text = docs.map(doc => doc.pageContent).join('\n\n');

      return text;
    } catch (error) {
      if (error.message.includes('Cannot find module')) {
        throw new Error('PDF Loader tool requires langchain and pdf-parse packages. Please install them: npm install langchain pdf-parse');
      }
      throw new Error(`PDF loading failed: ${error.message}`);
    }
  },
};
