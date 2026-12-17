/**
 * OpenAI Node
 * 
 * Integrates with OpenAI's API to provide access to GPT models.
 * Supports conversation memory, template expressions, and advanced parameters.
 * 
 * Features:
 * - Multiple GPT models (GPT-4o, GPT-4 Turbo, GPT-3.5, etc.)
 * - Conversation memory with Redis persistence
 * - Template expressions in messages ({{json.field}})
 * - JSON mode for structured outputs
 * - Advanced parameters (temperature, top_p, penalties, etc.)
 * - Automatic retry logic with exponential backoff
 * - Cost estimation per request
 * 
 * @module nodes/OpenAI
 */

import OpenAI from "openai";
import { MemoryManager } from "../../modules/ai/utils/MemoryManager";
import { AIMessage, OPENAI_MODELS } from "../../types/ai.types";
import {
  NodeDefinition,
  NodeInputData,
  NodeOutputData,
} from "../../types/node.types";

/**
 * OpenAI Node Definition
 * 
 * Provides integration with OpenAI's chat completion API.
 * Supports all major GPT models with configurable parameters.
 */
export const OpenAINode: NodeDefinition = {
  displayName: "OpenAI",
  name: "openai",
  group: ["ai", "transform"],
  version: 2,
  description: "Interact with OpenAI models (GPT-4, GPT-3.5, etc.)",
  ai: {
    description: "Use this node to generate text, answer questions, or process data using OpenAI's GPT models. It supports conversation history and advanced parameters.",
    useCases: [
      "Summarize long text or articles",
      "Generate creative content like emails or blog posts",
      "Extract structured data from unstructured text",
      "Chatbot and conversational agents"
    ],
    tags: ["llm", "gpt", "generative-ai", "nlp"],
    rules: [
      "Always set maxTokens to at least 500 for content generation",
      "Enable memory if the user mentions 'chat' or 'conversation'",
      "Use jsonMode if the user expects structured data"
    ],
    complexityScore: 4
  },
  icon: "svg:openai",
  color: "#000",
  defaults: {
    model: "gpt-4o-mini",
    temperature: 0.7,
    maxTokens: 1000,
    enableMemory: false,
    sessionId: "default",
  },
  inputs: ["main"],
  outputs: ["main"],
  credentials: [
    {
      name: "apiKey",
      displayName: "API Key",
      properties: [],
    },
  ],
  properties: [
    {name:"task",displayName:"Task",type:"options",default:"chat",options:[
      {name:"Chat",value:"chat"},{name:"Generate image",value:"image"},{name:"Analyze image",value:"vision"}]},
    {name:"agentProfile",displayName:"Workspace agent profile",type:"string",default:"",description:"Optional reusable instructions, knowledge and model."},
    {name:"imageModel",displayName:"Image model",type:"string",default:"gpt-image-1",displayOptions:{show:{task:["image"]}}},
    {name:"imageUrl",displayName:"Image URL or data URI",type:"string",default:"",displayOptions:{show:{task:["vision"]}}},
    {name:"responseSchema",displayName:"Strict JSON Schema",type:"json",default:"{}",displayOptions:{show:{task:["chat","vision"]}}},
    {
      displayName: "Authentication",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select an API Key credential to authenticate with OpenAI",
      placeholder: "Select credentials...",
      allowedTypes: ["apiKey"],
    },
    {
      displayName: "Model",
      name: "model",
      type: "options",
      required: true,
      default: "gpt-4o-mini",
      description: "The OpenAI model to use",
      options: Object.entries(OPENAI_MODELS).map(([value, info]) => ({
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
      description:
        "System instructions for the AI. You can use {{json.fieldName}} to reference input data.",
      placeholder: "You are a helpful AI assistant that...",
    },
    {
      displayName: "User Message",
      name: "userMessage",
      type: "expression",
      required: true,
      default: "",
      description:
        "The message to send to OpenAI. You can use {{json.fieldName}} to reference input data.",
      placeholder: "Enter your message or use {{json.field}}",
    },
    {
      displayName: "Temperature",
      name: "temperature",
      type: "number",
      required: false,
      default: 0.7,
      description:
        "Controls randomness. Higher values (e.g., 1.0) make output more random, lower values (e.g., 0.2) make it more focused and deterministic.",
      placeholder: "0.7",
    },
    {
      displayName: "Max Tokens",
      name: "maxTokens",
      type: "number",
      required: false,
      default: 1000,
      description: "Maximum number of tokens to generate in the response",
      placeholder: "1000",
    },
    {
      displayName: "Enable Conversation Memory",
      name: "enableMemory",
      type: "boolean",
      required: false,
      default: false,
      description: "Maintain conversation history across multiple executions",
    },
    {
      displayName: "Session ID",
      name: "sessionId",
      type: "string",
      required: false,
      default: "default",
      description: "Unique identifier for the conversation session",
      placeholder: "user-123-chat",
      displayOptions: {
        show: {
          enableMemory: [true],
        },
      },
    },
    {
      displayName: "JSON Mode",
      name: "jsonMode",
      type: "boolean",
      required: false,
      default: false,
      description:
        "Enable JSON mode for structured outputs (GPT-4 Turbo and newer)",
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      placeholder: "Add Option",
      default: {},
      description: "Additional OpenAI configuration options",
      options: [
        {
          name: "topP",
          displayName: "Top P",
          type: "number",
          default: 1,
          description:
            "Nucleus sampling parameter. Alternative to temperature. Range: 0.0 to 1.0",
          placeholder: "1",
        },
        {
          name: "frequencyPenalty",
          displayName: "Frequency Penalty",
          type: "number",
          default: 0,
          description:
            "Penalize tokens based on their frequency. Range: -2.0 to 2.0. Positive values reduce repetition",
          placeholder: "0",
        },
        {
          name: "presencePenalty",
          displayName: "Presence Penalty",
          type: "number",
          default: 0,
          description:
            "Penalize tokens based on their presence. Range: -2.0 to 2.0. Positive values encourage new topics",
          placeholder: "0",
        },
        {
          name: "stop",
          displayName: "Stop Sequences",
          type: "string",
          default: "",
          description:
            "Comma-separated list of sequences where the API will stop generating (max 4)",
          placeholder: "\\n\\n, END, ---",
        },
        {
          name: "seed",
          displayName: "Seed",
          type: "number",
          default: undefined,
          description:
            "Random seed for deterministic sampling. Use same seed for reproducible outputs",
          placeholder: "12345",
        },
        {
          name: "user",
          displayName: "User Identifier",
          type: "string",
          default: "",
          description:
            "Unique identifier for the end-user (helps OpenAI monitor and detect abuse)",
          placeholder: "user-123",
        },
        {
          name: "timeout",
          displayName: "Timeout (ms)",
          type: "number",
          default: 60000,
          description: "Request timeout in milliseconds",
          placeholder: "60000",
        },
        {
          name: "maxRetries",
          displayName: "Max Retries",
          type: "number",
          default: 2,
          description: "Number of retry attempts for failed requests",
          placeholder: "2",
        },
      ] as any,
    },
  ],
  execute: async function (
    inputData: NodeInputData
  ): Promise<NodeOutputData[]> {
    // Get parameters
    const agent=this.getNodeParameter("agentProfile")
    const task=this.getNodeParameter("task")||"chat"
    const profile=agent?await (await import("../Automation/records")).profileFor(this,agent):undefined
    const model = profile?.model || this.getNodeParameter("model") as string;
    const systemPrompt = [profile?.instructions,profile?.knowledge,this.getNodeParameter("systemPrompt")].filter(Boolean).join("\n");
    const temperature = this.getNodeParameter("temperature") as number;
    const maxTokens = this.getNodeParameter("maxTokens") as number;
    const enableMemory = this.getNodeParameter("enableMemory") as boolean;
    const sessionId = this.getNodeParameter("sessionId") as string;
    const jsonMode = this.getNodeParameter("jsonMode") as boolean;
    const userMessageParam = this.getNodeParameter("userMessage") as string;
    const options = (this.getNodeParameter("options") ?? {}) as any;

    // Get credentials
    let credentials;
    try {
      credentials = await this.getCredentials("apiKey");
    } catch {
      throw new Error(
        "OpenAI API key is required. Please select a credential in the 'Authentication' field or create a new API Key credential."
      );
    }

    if (!credentials || !credentials.apiKey) {
      throw new Error(
        "OpenAI API key is required. Please configure credentials with a valid API key."
      );
    }

    // Initialize OpenAI client
    const openai = new OpenAI({
      apiKey: credentials.apiKey as string,
    });

    // Resolve user message with input data (supports {{json.field}} expressions)
    const items = this.extractJsonData(
      this.normalizeInputItems(inputData.main || [])
    );
    const userMessage =
      items.length > 0
        ? this.resolveValue(userMessageParam, items[0])
        : userMessageParam;

    // Validate user message
    if (!userMessage || userMessage.trim() === "") {
      throw new Error("User message cannot be empty");
    }

    if(task==="image"){
      if(!profile)await (await import("../Automation/records")).permit(this,"image")
      const generated=await openai.images.generate({model:this.getNodeParameter("imageModel")||"gpt-image-1",prompt:[systemPrompt,userMessage].filter(Boolean).join("\n"),n:1},{maxRetries:0,signal:this.signal})
      const image=generated.data?.[0]
      if(!image?.b64_json&&!image?.url)throw Error("Image provider returned no image")
      return [{main:[{json:{url:image.url,base64:image.b64_json}}]}]
    }
    // Get memory manager
    const memoryManager = MemoryManager.getInstance();

    // Build messages array
    const messages: AIMessage[] = [];

    // Add conversation history if memory is enabled
    if (enableMemory) {
      const memory = await memoryManager.getMemory(sessionId);

      // Add system prompt if this is the first message
      if (memory.messages.length === 0 && systemPrompt) {
        const systemMessage: AIMessage = {
          role: "system",
          content: systemPrompt,
          timestamp: Date.now(),
        };
        await memoryManager.addMessage(sessionId, systemMessage);
        messages.push(systemMessage);
      } else {
        // Use existing messages
        messages.push(...memory.messages);
      }
    } else {
      // No memory - just system prompt and current message
      if (systemPrompt) {
        messages.push({
          role: "system",
          content: systemPrompt,
          timestamp: Date.now(),
        });
      }
    }

    // Add current user message
    const currentUserMessage: AIMessage = {
      role: "user",
      content: userMessage,
      timestamp: Date.now(),
    };
    messages.push(currentUserMessage);

    // Save user message to memory if enabled
    if (enableMemory) {
      await memoryManager.addMessage(sessionId, currentUserMessage);
    }

    this.logger.info("Sending request to OpenAI", {
      model,
      messageCount: messages.length,
      sessionId: enableMemory ? sessionId : "none",
      temperature,
      maxTokens,
    });

    try {
      // Prepare request options
      const requestOptions: any = {
        model,
        messages: messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        temperature,
        max_tokens: maxTokens,
      };

      // Add JSON mode if enabled (for compatible models)
      if (jsonMode && (model.includes("gpt-4") || model.includes("gpt-3.5"))) {
        requestOptions.response_format = { type: "json_object" };
      }

      if(task==="vision"){
        const url=this.getNodeParameter("imageUrl")
        if(typeof url!=="string"||! /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(url))throw Error("Provide an HTTPS image or data URI")
        requestOptions.messages.at(-1).content=[{type:"text",text:userMessage},{type:"image_url",image_url:{url}}]
      }
      const schema=(await import("../Automation/common")).object(this.getNodeParameter("responseSchema"))
      if(Object.keys(schema).length)requestOptions.response_format={type:"json_schema",json_schema:{name:"result",strict:true,schema}}
      // Add advanced options if provided
      if (options.topP !== undefined && options.topP !== 1) {
        requestOptions.top_p = options.topP;
      }
      if (options.frequencyPenalty !== undefined && options.frequencyPenalty !== 0) {
        requestOptions.frequency_penalty = options.frequencyPenalty;
      }
      if (options.presencePenalty !== undefined && options.presencePenalty !== 0) {
        requestOptions.presence_penalty = options.presencePenalty;
      }
      if (options.stop) {
        requestOptions.stop = options.stop.split(",").map((s: string) => s.trim()).filter((s: string) => s);
      }
      if (options.seed !== undefined) {
        requestOptions.seed = options.seed;
      }
      if (options.user) {
        requestOptions.user = options.user;
      }

      // Configure timeout and retries
      const timeout = options.timeout || 60000;
      const maxRetries = options.maxRetries !== undefined ? options.maxRetries : 2;

      // Make API call with retry logic
      const completion = await openai.chat.completions.create(requestOptions, {
        timeout,
        maxRetries,
      });

      const response = completion.choices[0];
      const assistantMessage = response.message.content || "";

      // Save assistant response to memory if enabled
      if (enableMemory) {
        const assistantAIMessage: AIMessage = {
          role: "assistant",
          content: assistantMessage,
          timestamp: Date.now(),
        };
        await memoryManager.addMessage(sessionId, assistantAIMessage);
      }

      // Calculate estimated cost
      const modelInfo = OPENAI_MODELS[model as keyof typeof OPENAI_MODELS];
      const promptTokens = completion.usage?.prompt_tokens || 0;
      const completionTokens = completion.usage?.completion_tokens || 0;
      const totalTokens = completion.usage?.total_tokens || 0;

      const estimatedCost =
        (promptTokens / 1000) * modelInfo.costPer1kInput +
        (completionTokens / 1000) * modelInfo.costPer1kOutput;

      this.logger.info("OpenAI request completed", {
        model,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCost: `$${estimatedCost.toFixed(6)}`,
        finishReason: response.finish_reason,
      });

      // Return output
      return [
        {
          main: [
            {
              json: {
                response: assistantMessage,
                model,
                usage: {
                  promptTokens,
                  completionTokens,
                  totalTokens,
                  estimatedCost,
                },
                finishReason: response.finish_reason,
                sessionId: enableMemory ? sessionId : null,
                conversationLength: enableMemory
                  ? (await memoryManager.getMemory(sessionId)).messages.length
                  : messages.length,
              },
            },
          ],
        },
      ];
    } catch (error: any) {
      this.logger.error("OpenAI request failed", {
        error: error.message,
        model,
        sessionId: enableMemory ? sessionId : "none",
      });

      // Provide helpful error messages
      if (error.status === 401) {
        throw new Error(
          "Invalid OpenAI API key. Please check your credentials."
        );
      } else if (error.status === 429) {
        throw new Error("OpenAI rate limit exceeded. Please try again later.");
      } else if (error.status === 500) {
        throw new Error("OpenAI service error. Please try again later.");
      } else {
        throw new Error(`OpenAI error: ${error.message}`);
      }
    }
  },
};
