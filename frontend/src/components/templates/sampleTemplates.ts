import { automationTemplates } from './automationTemplates'
// Import sample workflow templates exported from the workflow editor
import loopNodeTest from './samples/loop_node_test_20251208T142252.json'
import aiAgentNodeTest from './samples/ai_agent_node_test_20251210T094520.json'
import aiAgentNodeTestOld from './samples/ai_agent_node_test_20251208T142406.json'
import ifElseNodeTest from './samples/ifelse_node_test_20251208T142354.json'
import nodeWaitTest from './samples/node_wait_test_20251208T142243.json'
import switchExpressionMode from './samples/switch_expression_mode_20251208T142238.json'
import switchRuleMode from './samples/switch_rule_mode_20251208T142224.json'

// Template metadata that we add on top of the workflow export
interface TemplateMetadata {
  id: string
  description: string
  longDescription: string
  category: string
  tags: string[]
  downloads: number
  rating: number
  author: string
  featured: boolean
}

// Workflow export structure from the editor
export interface WorkflowExport {
  version: string
  exportedAt: string
  exportedBy: string
  workflow: {
    title: string
    name: string
    description: string
    nodes: Array<{
      id: string
      name: string
      type: string
      disabled?: boolean
      position: { x: number; y: number }
      parameters?: Record<string, any>
      parentId?: string
      style?: { width?: number; height?: number }
    }>
    connections: Array<{
      id: string
      sourceNodeId: string
      targetNodeId: string
      sourceOutput: string
      targetInput: string
    }>
    settings?: Record<string, any>
    metadata?: Record<string, any>
    tags?: string[]
    category?: string
  }
  checksum: string
}

// Combined template type with workflow data
export interface Template {
  id: string
  name: string
  description: string
  longDescription: string
  category: string
  tags: string[]
  nodeCount: number
  downloads: number
  rating: number
  author: string
  featured: boolean
  createdAt: Date
  updatedAt: Date
  // Actual workflow data from export
  workflow: WorkflowExport['workflow']
}

// Template metadata for each sample
const templateMetadata: Record<string, TemplateMetadata> = {
  'loop-node-test': {
    id: 'loop-node-test',
    description: 'Demonstrates loop node functionality with repeat iterations and data preview.',
    longDescription: 'This template shows how to use the Loop node to iterate over data or repeat actions a specified number of times. Includes data preview nodes to visualize the loop output at each iteration and when complete.',
    category: 'Control Flow',
    tags: ['loop', 'iteration', 'control-flow', 'data-preview'],
    downloads: 342,
    rating: 4.6,
    author: 'NodeDrop Team',
    featured: false,
  },
  'ai-agent-node-test': {
    id: 'ai-agent-node-test',
    description: 'AI Agent workflow with chat interface, memory, and tool integration.',
    longDescription: 'A complete AI Agent setup featuring a chat interface, OpenAI model integration, window memory for conversation context, and HTTP tool for external API calls. Perfect starting point for building conversational AI applications.',
    category: 'AI & ML',
    tags: ['ai', 'agent', 'chat', 'openai', 'memory', 'tools'],
    downloads: 1250,
    rating: 4.9,
    author: 'NodeDrop Team',
    featured: true,
  },
  'ai-agent-node-test-old': {
    id: 'ai-agent-node-test-old',
    description: 'Basic AI Agent workflow with chat and model integration.',
    longDescription: 'A simpler AI Agent configuration demonstrating the core components needed for AI-powered workflows. Good for learning the basics before moving to more complex setups.',
    category: 'AI & ML',
    tags: ['ai', 'agent', 'chat', 'openai'],
    downloads: 890,
    rating: 4.5,
    author: 'NodeDrop Team',
    featured: false,
  },
  'ifelse-node-test': {
    id: 'ifelse-node-test',
    description: 'Conditional branching with If/Else node for decision-based workflows.',
    longDescription: 'Learn how to implement conditional logic in your workflows using the If/Else node. This template demonstrates branching based on conditions with separate paths for true and false outcomes.',
    category: 'Control Flow',
    tags: ['condition', 'if-else', 'branching', 'logic'],
    downloads: 567,
    rating: 4.7,
    author: 'NodeDrop Team',
    featured: false,
  },
  'node-wait-test': {
    id: 'node-wait-test',
    description: 'Delay and timing control with Wait node for scheduled actions.',
    longDescription: 'Demonstrates how to add delays and timing control to your workflows. Use the Wait node to pause execution for a specified duration before continuing to the next step.',
    category: 'Control Flow',
    tags: ['wait', 'delay', 'timing', 'schedule'],
    downloads: 423,
    rating: 4.4,
    author: 'NodeDrop Team',
    featured: false,
  },
  'switch-expression-mode': {
    id: 'switch-expression-mode',
    description: 'Multi-way branching using Switch node in expression mode.',
    longDescription: 'Advanced routing using the Switch node with expression-based conditions. Route data to different paths based on complex expressions and multiple conditions.',
    category: 'Control Flow',
    tags: ['switch', 'routing', 'expression', 'multi-branch'],
    downloads: 389,
    rating: 4.5,
    author: 'NodeDrop Team',
    featured: false,
  },
  'switch-rule-mode': {
    id: 'switch-rule-mode',
    description: 'Multi-way branching using Switch node with rule-based routing.',
    longDescription: 'Route data through multiple paths using the Switch node with predefined rules. Each rule defines conditions that determine which output path the data follows.',
    category: 'Control Flow',
    tags: ['switch', 'routing', 'rules', 'multi-branch'],
    downloads: 356,
    rating: 4.4,
    author: 'NodeDrop Team',
    featured: false,
  },
}

// Transform workflow export to template format
function createTemplate(
  workflowExport: WorkflowExport,
  metadata: TemplateMetadata
): Template {
  const workflow = workflowExport.workflow

  return {
    id: metadata.id,
    name: workflow.title || workflow.name,
    description: metadata.description,
    longDescription: metadata.longDescription,
    category: metadata.category,
    tags: metadata.tags,
    nodeCount: workflow.nodes.length,
    downloads: metadata.downloads,
    rating: metadata.rating,
    author: metadata.author,
    featured: metadata.featured,
    createdAt: new Date(workflowExport.exportedAt),
    updatedAt: new Date(workflowExport.exportedAt),
    workflow: workflow,
  }
}

// Export all sample templates
export const sampleTemplates: Template[] = [
  ...automationTemplates,
  createTemplate(aiAgentNodeTest as WorkflowExport, templateMetadata['ai-agent-node-test']),
  createTemplate(loopNodeTest as WorkflowExport, templateMetadata['loop-node-test']),
  createTemplate(ifElseNodeTest as WorkflowExport, templateMetadata['ifelse-node-test']),
  createTemplate(nodeWaitTest as WorkflowExport, templateMetadata['node-wait-test']),
  createTemplate(switchExpressionMode as WorkflowExport, templateMetadata['switch-expression-mode']),
  createTemplate(switchRuleMode as WorkflowExport, templateMetadata['switch-rule-mode']),
  createTemplate(aiAgentNodeTestOld as WorkflowExport, templateMetadata['ai-agent-node-test-old']),
]

// Get unique categories from templates
export const templateCategories = ['All', ...new Set(sampleTemplates.map(t => t.category))]
