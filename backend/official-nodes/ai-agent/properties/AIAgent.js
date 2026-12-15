module.exports = {
  properties: [
    {
      displayName: 'System Prompt',
      name: 'systemPrompt',
      type: 'expression',
      required: false,
      default: 'You are a helpful AI assistant.',
      description: 'Instructions that define the agent\'s behavior and personality',
      placeholder: 'You are a helpful assistant that...',
      typeOptions: {
        rows: 4,
      },
    },
    {
      displayName: 'User Message',
      name: 'userMessage',
      type: 'expression',
      required: true,
      default: '',
      description: 'The message to send to the agent. Supports {{json.field}} expressions',
      placeholder: 'Enter your message or use {{json.field}}',
      typeOptions: {
        rows: 3,
      },
    },
    {
      displayName: 'Max Iterations',
      name: 'maxIterations',
      type: 'number',
      required: false,
      default: 10,
      description: 'Maximum number of agent loop iterations to prevent infinite loops',
      placeholder: '10',
      typeOptions: {
        minValue: 1,
        maxValue: 50,
      },
    },
    {
      displayName: 'Options',
      name: 'options',
      type: 'collection',
      placeholder: 'Add Option',
      default: {},
      description: 'Additional agent configuration options',
      options: [
        {
          name: 'toolChoice',
          displayName: 'Tool Choice',
          type: 'options',
          default: 'auto',
          description: 'Control when the agent can use tools',
          options: [
            {
              name: 'Auto (Model Decides)',
              value: 'auto',
              description: 'Let the model decide when to use tools',
            },
            {
              name: 'Required (Must Use Tool)',
              value: 'required',
              description: 'Force the model to use at least one tool',
            },
            {
              name: 'None (Disable Tools)',
              value: 'none',
              description: 'Disable tool usage completely',
            },
          ],
        },
        {
          name: 'outputFormat',
          displayName: 'Output Format',
          type: 'options',
          default: 'json',
          description: 'Format of the agent response',
          options: [
            {
              name: 'Text Only',
              value: 'text',
              description: 'Return only the response text',
            },
            {
              name: 'JSON',
              value: 'json',
              description: 'Return structured JSON response',
            },
            {
              name: 'Structured JSON (with Schema)',
              value: 'structured',
              description: 'Return JSON matching a defined schema',
            },
            {
              name: 'Full (with metadata)',
              value: 'full',
              description: 'Return response with execution metadata',
            },
          ],
        },
        {
          name: 'outputSchema',
          displayName: 'Output Schema',
          type: 'json',
          displayOptions: {
            show: {
              outputFormat: ['structured'],
            },
          },
          default: '{\n  "type": "object",\n  "properties": {\n    "answer": {\n      "type": "string",\n      "description": "The main answer"\n    }\n  },\n  "required": ["answer"]\n}',
          description: 'JSON Schema defining the expected output structure. The LLM will be forced to return data matching this schema.',
          placeholder: 'Enter JSON Schema...',
          typeOptions: {
            rows: 10,
          },
        },
        {
          name: 'schemaName',
          displayName: 'Schema Name',
          type: 'string',
          displayOptions: {
            show: {
              outputFormat: ['structured'],
            },
          },
          default: 'response',
          description: 'Name for the structured output schema (used by the LLM)',
          placeholder: 'response',
        },
        {
          name: 'schemaDescription',
          displayName: 'Schema Description',
          type: 'string',
          displayOptions: {
            show: {
              outputFormat: ['structured'],
            },
          },
          default: 'Structured response from the agent',
          description: 'Description of what the structured output represents',
          placeholder: 'Structured response from the agent',
          typeOptions: {
            rows: 2,
          },
        },
        {
          name: 'sessionId',
          displayName: 'Session ID',
          type: 'string',
          default: '',
          placeholder: '{{json.userId}}',
          description: 'Unique identifier for conversation context (supports expressions)',
        },
        {
          name: 'timeout',
          displayName: 'Timeout (ms)',
          type: 'number',
          default: 300000,
          description: 'Maximum execution time in milliseconds (5 minutes default)',
          placeholder: '300000',
          typeOptions: {
            minValue: 1000,
            maxValue: 600000,
          },
        },
      ],
    },
  ],
};
