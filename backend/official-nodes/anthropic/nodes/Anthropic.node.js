/**
 * Anthropic Claude Node
 *
 * Interact with Anthropic's Claude models for text generation, analysis, and reasoning.
 * Supports Claude 3.5 Sonnet, Opus, and Haiku models.
 */

const fetch = require("node-fetch");

const ANTHROPIC_MODELS = {
  "claude-sonnet-4-20250514": {
    name: "Claude 3.5 Sonnet (New)",
    contextWindow: 200000,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
  },
  "claude-3-5-sonnet-20241022": {
    name: "Claude 3.5 Sonnet",
    contextWindow: 200000,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
  },
  "claude-3-opus-20240229": {
    name: "Claude 3 Opus",
    contextWindow: 200000,
    costPer1kInput: 0.015,
    costPer1kOutput: 0.075,
  },
  "claude-3-haiku-20240307": {
    name: "Claude 3 Haiku",
    contextWindow: 200000,
    costPer1kInput: 0.00025,
    costPer1kOutput: 0.00125,
  },
};

const AnthropicNode = {
  displayName: "Anthropic (Claude)",
  name: "anthropic",
  group: ["ai", "transform"],
  description: "Interact with Anthropic Claude models for text generation and analysis",
  version: 3,
  ai: {
    description: "Use Anthropic's Claude models for text generation. Strong at reasoning, coding, and handling large contexts (up to 200k tokens).",
    useCases: [
      "Analyze large documents",
      "Generate complex code",
      "Reasoning and logic tasks",
      "Content creation and editing"
    ],
    tags: ["ai", "llm", "anthropic", "claude", "text generation", "reasoning"],
    rules: [
      "Use 'Claude 3.5 Sonnet' for best balance of speed and intelligence",
      "Use 'Opus' for most complex tasks",
      "Use 'Haiku' for fast, simple tasks"
    ],
    complexityScore: 3
  },
  icon: "file:icon.svg",
  color: "#D97757",
  defaults: {
    name: "Anthropic",
  },
  inputs: ["main"],
  outputs: ["main"],
  credentials: [
    {
      name: "anthropicApi",
      displayName: "Anthropic API",
      required: true,
    },
  ],
  properties: [
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select Anthropic API credentials",
      placeholder: "Select credentials...",
      allowedTypes: ["anthropicApi"],
    },
    {
      displayName: "Model",
      name: "model",
      type: "options",
      required: true,
      default: "claude-sonnet-4-20250514",
      description: "The Claude model to use",
      options: Object.entries(ANTHROPIC_MODELS).map(([value, info]) => ({
        name: `${info.name} (${info.contextWindow.toLocaleString()} tokens)`,
        value,
      })),
    },
    {
      displayName: "System Prompt",
      name: "systemPrompt",
      type: "string",
      required: false,
      default: "You are a helpful AI assistant.",
      description: "System instructions for Claude",
      placeholder: "You are a helpful AI assistant that...",
      typeOptions: {
        rows: 3,
      },
    },
    {
      displayName: "User Message",
      name: "userMessage",
      type: "string",
      required: true,
      default: "",
      description: "The message to send to Claude. Supports expressions like ={{$json.field}}",
      placeholder: "Enter your message or use ={{$json.field}}",
      typeOptions: {
        rows: 4,
      },
    },
    {
      displayName: "Temperature",
      name: "temperature",
      type: "number",
      required: false,
      default: 0.7,
      description: "Controls randomness. Range: 0.0 to 1.0. Higher values make output more random.",
      placeholder: "0.7",
      typeOptions: {
        minValue: 0,
        maxValue: 1,
        numberPrecision: 2,
      },
    },
    {
      displayName: "Max Tokens",
      name: "maxTokens",
      type: "number",
      required: false,
      default: 1024,
      description: "Maximum number of tokens to generate in the response",
      placeholder: "1024",
      typeOptions: {
        minValue: 1,
        maxValue: 4096,
      },
    },
  ],

  execute: async function (inputData) {
    const items = inputData.main?.[0] || [];
    const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

    const results = [];

    for (let i = 0; i < itemsToProcess.length; i++) {
      const item = itemsToProcess[i];

      try {
        // Get parameters
        const model = await this.getNodeParameter("model");
        const systemPrompt = await this.getNodeParameter("systemPrompt");
        const userMessage = await this.getNodeParameter("userMessage");
        const temperature = await this.getNodeParameter("temperature");
        const maxTokens = await this.getNodeParameter("maxTokens");

        // Get credentials
        const credentials = await this.getCredentials("anthropicApi");
        if (!credentials || !credentials.apiKey) {
          throw new Error("Anthropic API key is required. Please configure credentials.");
        }

        // Resolve user message with input data
        const resolvedMessage = this.resolveValue ? this.resolveValue(userMessage, item.json) : userMessage;

        if (!resolvedMessage || resolvedMessage.trim() === "") {
          throw new Error("User message cannot be empty");
        }

        this.logger?.info("[Anthropic] Sending request", {
          model,
          messageLength: resolvedMessage.length,
          temperature,
          maxTokens,
        });

        // Make API call
        const response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": credentials.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model,
            system: systemPrompt || "You are a helpful AI assistant.",
            messages: [
              {
                role: "user",
                content: resolvedMessage,
              },
            ],
            temperature,
            max_tokens: maxTokens,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          const errorMessage = errorData.error?.message || response.statusText;

          if (response.status === 401) {
            throw new Error("Invalid Anthropic API key. Please check your credentials.");
          } else if (response.status === 429) {
            throw new Error("Anthropic rate limit exceeded. Please try again later.");
          } else if (response.status === 500 || response.status === 529) {
            throw new Error("Anthropic service error. Please try again later.");
          } else {
            throw new Error(`Anthropic API error: ${errorMessage}`);
          }
        }

        const data = await response.json();

        // Extract response content
        const assistantMessage = data.content
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("\n");

        // Calculate estimated cost
        const modelInfo = ANTHROPIC_MODELS[model];
        const promptTokens = data.usage.input_tokens;
        const completionTokens = data.usage.output_tokens;
        const totalTokens = promptTokens + completionTokens;

        const estimatedCost =
          (promptTokens / 1000) * modelInfo.costPer1kInput +
          (completionTokens / 1000) * modelInfo.costPer1kOutput;

        this.logger?.info("[Anthropic] Request completed", {
          model,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCost: estimatedCost.toFixed(6),
          stopReason: data.stop_reason,
        });

        // Return output
        results.push({
          json: {
            response: assistantMessage,
            model,
            usage: {
              promptTokens,
              completionTokens,
              totalTokens,
              estimatedCost,
            },
            stopReason: data.stop_reason,
          },
        });
      } catch (error) {
        this.logger?.error("[Anthropic] Request failed", {
          error: error.message,
          itemIndex: i,
        });

        results.push({
          json: {
            error: true,
            errorMessage: error.message,
            errorDetails: error.toString(),
          },
        });
      }
    }

    return [{ main: results }];
  },
};

module.exports = AnthropicNode;
