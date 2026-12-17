import type { WorkflowNode, WorkflowConnection } from './ExecutionStateStore'
import { AppError } from '../../middleware/errorHandler'
const allowed = new Set([
  'manual-trigger',
  'json',
  'set',
  'filter',
  'transform',
  'data-preview',
  'aggregate',
  'text-parser',
  'html',
  'seo-analysis',
  'content-discovery',
  'google-search-console',
  'google-analytics-4',
  'stripe-reports',
  'repository',
  'build-test',
  'ai-coding-agent',
  'browser-automation',
  'human-approval',
  'openai',
])
export function replayPlan(
  snapshot: { nodes: WorkflowNode[]; connections: WorkflowConnection[]; triggerNodeId: string },
  target: string,
  mode: string,
  records: { nodeId: string; status: string; outputData: unknown }[],
  initial: unknown
) {
  const fail = (reason: string): never => {
    throw new AppError(reason, 409, 'REPLAY_UNAVAILABLE')
  }
  if (!['only', 'from', 'through'].includes(mode)) return fail('Choose a replay mode')
  const nodes: WorkflowNode[] = []
  const edges: WorkflowConnection[] = []
  let next = snapshot.triggerNodeId
  while (next) {
    const node = snapshot.nodes.find((n) => n.id === next)
    if (!node || nodes.includes(node)) return fail('Invalid or cyclic snapshot')
    nodes.push(node)
    const links = snapshot.connections.filter((e) => e.sourceNodeId === next)
    if (!links.length) break
    if (
      links.length > 1 ||
      (links[0].sourceOutput || 'main') !== 'main' ||
      (links[0].targetInput || 'main') !== 'main'
    )
      return fail('Use a single main path for step replay')
    edges.push(links[0])
    next = links[0].targetNodeId
  }
  const i = nodes.findIndex((n) => n.id === target)
  if (i < 0 || nodes.length !== snapshot.nodes.length || edges.length !== snapshot.connections.length)
    return fail('Select a node in a linear workflow')
  const start = mode === 'through' ? 0 : i,
    end = mode === 'from' ? nodes.length : i + 1
  const selected = nodes.slice(start, end)
  for (const node of selected) {
    const read =
      node.type === 'data-tables' && ['get', 'list', 'summarize'].includes(node.parameters?.operation)
    if (!read && !allowed.has(node.type)) return fail('Start a fresh run for external actions or writes')
    if (start && /\$node|\$items|\$\(/.test(JSON.stringify(node.parameters)))
      return fail('Run through this step to resolve earlier references')
  }
  let triggerData = initial
  if (start) {
    const previous = records.filter((r) => r.nodeId === nodes[start - 1].id && r.status === 'SUCCESS')
    const output = previous[0]?.outputData as { main?: { json?: unknown }[] }
    if (previous.length !== 1 || output?.main?.length !== 1 || !output.main[0]?.json)
      return fail('Expected one successful saved input item')
    triggerData = output.main[0].json
  }
  return {
    nodes: selected,
    connections: edges.slice(start, end - 1),
    triggerNodeId: selected[0].id,
    triggerData,
  }
}
