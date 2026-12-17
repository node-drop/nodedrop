module.exports = {
  properties: [
    {
      displayName: 'System Prompt',
      name: 'systemPrompt',
      type: 'expression',
      required: false,
      default: `You are a Supervisor Agent that coordinates a team of specialized worker agents.

Your role is to:
1. Analyze the user's request and break it down into subtasks
2. Delegate subtasks to the most appropriate worker agent(s)
3. Review results from workers and synthesize a final response
4. Ask follow-up questions to workers if their responses are incomplete

When delegating, consider each agent's specialty and capabilities.
You can delegate to multiple agents in parallel for independent tasks.
Always provide clear, specific instructions when delegating.`,
      description: 'Instructions that define how the supervisor coordinates agents',
      placeholder: 'You are a supervisor that coordinates...',
      typeOptions: {
        rows: 6,
      },
    },
    {
      displayName: 'User Message',
      name: 'userMessage',
      type: 'expression',
      required: true,
      default: '',
      description: 'The task or message to process. Supports {{json.field}} expressions',
      placeholder: 'Enter the task or use {{json.field}}',
      typeOptions: {
        rows: 3,
      },
    },
    {
      displayName: 'Routing Strategy',
      name: 'routingStrategy',
      type: 'options',
      required: false,
      default: 'auto',
      description: 'How the supervisor decides which agent(s) to use',
      options: [
        {
          name: 'Auto (Supervisor Decides)',
          value: 'auto',
          description: 'Supervisor analyzes task and picks best agent(s)',
        },
        {
          name: 'Broadcast (All Agents)',
          value: 'broadcast',
          description: 'Send task to all agents and aggregate results',
        },
        {
          name: 'Sequential (Chain)',
          value: 'sequential',
          description: 'Pass task through agents in order, each building on previous',
        },
      ],
    },
    {
      displayName: 'Max Iterations',
      name: 'maxIterations',
      type: 'number',
      required: false,
      default: 5,
      description: 'Maximum supervisor reasoning iterations',
      placeholder: '5',
      typeOptions: {
        minValue: 1,
        maxValue: 20,
      },
    },
    {
      displayName: 'Max Delegations',
      name: 'maxDelegations',
      type: 'number',
      required: false,
      default: 10,
      description: 'Maximum total delegations to worker agents',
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
      description: 'Additional supervisor configuration options',
      options: [
        {
          name: 'aggregationMode',
          displayName: 'Result Aggregation',
          type: 'options',
          default: 'synthesize',
          description: 'How to combine results from multiple agents',
          options: [
            {
              name: 'Synthesize (AI Summary)',
              value: 'synthesize',
              description: 'Supervisor creates unified response from all results',
            },
            {
              name: 'Concatenate',
              value: 'concatenate',
              description: 'Combine all agent responses sequentially',
            },
            {
              name: 'Best Result',
              value: 'best',
              description: 'Supervisor picks the best single response',
            },
            {
              name: 'Structured',
              value: 'structured',
              description: 'Return results as structured object by agent',
            },
          ],
        },
        {
          name: 'parallelExecution',
          displayName: 'Parallel Execution',
          type: 'boolean',
          default: true,
          description: 'Execute independent agent tasks in parallel',
        },
        {
          name: 'shareContext',
          displayName: 'Share Context Between Agents',
          type: 'boolean',
          default: true,
          description: 'Share conversation context and previous results with agents',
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
          default: 600000,
          description: 'Maximum execution time in milliseconds (10 minutes default)',
          placeholder: '600000',
          typeOptions: {
            minValue: 10000,
            maxValue: 1800000,
          },
        },
      ],
    },
  ],
};
