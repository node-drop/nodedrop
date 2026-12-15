import { describe, expect, it, mock } from 'bun:test'
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test'
import type { NodeService } from '@/services/nodes/NodeService'

const findSettings = mock(async () => null)
const db = { query: { userAiSettings: { findFirst: findSettings } } }
mock.module('@/db/client', () => ({ db }))
mock.module('@/services/CredentialService.factory', () => ({ getCredentialService: mock() }))
mock.module('./NodeEmbeddingService', () => ({
  NodeEmbeddingService: { getInstance: () => ({ isEnabled: () => true, findSimilarNodes: async () => ['start'] }) }
}))

const toolStep = (toolName: string, input: object) => ({
  stream: convertArrayToReadableStream([
    { type: 'stream-start', warnings: [] },
    { type: 'tool-call', toolCallId: 'call-' + toolName, toolName, input: JSON.stringify(input) },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } }
  ])
})
const replies = [
    toolStep('get_latest_execution_logs', {}),
    toolStep('advise_user', { message: 'Based on the logs, authentication failed.' }),
    { stream: convertArrayToReadableStream([
      { type: 'stream-start', warnings: [] },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } }
    ]) }
]
const model = new MockLanguageModelV3({ doStream: async () => {
  const reply = replies.shift()
  if (!reply) throw new Error('Unexpected extra provider call')
  return reply
} })
mock.module('@ai-sdk/openai', () => ({ createOpenAI: () => () => model }))
const { AIService } = await import('./AIService')
const { getExecutionLogsHandler } = await import('../tools/handlers/getExecutionLogs.handler')

describe('AI agent workflow diagnostics', () => {
  it('passes the intermediate tool response back to the model and returns final advice', async () => {
    const original = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'synthetic'
    try {
      const service = new AIService({ getNodeTypes: async () => [] } as unknown as NodeService)
      const result = await service.generateWorkflow({
        prompt: 'Why did it fail?',
        executionContext: { lastRunStatus: 'error', errors: [{ nodeId: 'start', error: 'Auth failed' }], logs: ['Step failed'] }
      })
      const second = model.doStreamCalls[1].prompt
      const tool = second.find(entry => entry.role === 'tool')
      expect(JSON.stringify(tool)).toContain('get_latest_execution_logs')
      expect(JSON.stringify(tool)).toContain('Auth failed')
      expect(result.message).toContain('Based on the logs')
      expect(result.workflow).toBeNull()
    } finally {
      if (original === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = original
    }
  })

  it('does not request database logs without authenticated workspace context', async () => {
    const findFirst = mock()
    const result = await getExecutionLogsHandler.execute({}, {
      request: { workflowId: 'wf', prompt: 'Explain failure' },
      db: { query: { executions: { findFirst } } }
    })
    expect(result).toMatchObject({ data: { status: 'not_found' } })
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('requires workflow ownership in the current workspace before loading logs', async () => {
    const findFirst = mock()
    const result = await getExecutionLogsHandler.execute({}, {
      request: { workflowId: 'wf', userId: 'member', workspaceId: 'ws', prompt: 'Explain failure' },
      db: { query: { workflows: { findFirst: async () => undefined }, executions: { findFirst } } }
    })
    expect(result).toMatchObject({ data: { status: 'not_found' } })
    expect(findFirst).not.toHaveBeenCalled()
  })
})
