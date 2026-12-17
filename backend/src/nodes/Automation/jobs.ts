import { define, field, required, bounded, type Context, type Data } from './common'
import { query, key, scope, permit, digest, json } from './records'
import { ExecutionPauseError } from '../../errors/ExecutionPauseError'

export async function pause(
  ctx: Context,
  kind: string,
  profile: string,
  payload: Data,
  items: Data[],
  hours = 24
) {
  const { executionId, workflowId, nodeId, userId } = ctx
  const w = scope(ctx)
  if (!executionId || !workflowId || !nodeId || !userId)
    throw Error('Run the saved workflow to start a durable job')
  const args = json(payload)
  const { getWaitJobManager } = await import('../../services/execution/WaitJobManager')
  const manager = getWaitJobManager()
  if (!manager) throw Error('Wait service is unavailable')
  await permit(ctx, kind, kind === 'human-approval' ? undefined : profile)
  const resumeAt = new Date(Date.now() + bounded(hours, 24, 720) * 3600000)
  const waitId = await manager.scheduleWaitForWebhook({
    executionId,
    workflowId,
    nodeId,
    userId,
    resumeAt,
    inputData: items.map((json) => ({ json })),
    reason: kind,
    webhookOptions: { authConfig: { type: 'internal' }, httpMethod: 'INTERNAL' },
  })
  try {
    await query('insert into automation_jobs(id,workspace,kind,profile,payload) values($1,$2,$3,$4,$5)', [
      waitId,
      w,
      kind,
      profile,
      args,
    ])
  } catch (e) {
    await manager.cancelWait(waitId)
    throw e
  }
  throw new ExecutionPauseError({
    waitId,
    waitType: 'webhook',
    resumeAt,
    outputData: { waitId, kind, profile, status: 'pending' },
    message: 'Waiting for ' + kind,
  })
}
export const HumanApproval = define(
  'human-approval',
  'Human Approval',
  'Pause until an authorized reviewer approves this exact input. Rejection or change requests stop the run.',
  {
    async review(a, c, items) {
      const action = a.action ?? items[0] ?? {}
      return pause(
        c,
        'human-approval',
        a.reviewer ? key(a.reviewer) : 'admins',
        { title: required(a.title, 'review title'), action, digest: digest(action), items },
        items,
        a.hours
      )
    },
  },
  [
    field('title', 'Review title', 'Review proposed changes', true),
    field('reviewer', 'Reviewer user ID', 'Workspace admins'),
  ],
  undefined,
  '{"hours":24}',
  true
)

function runner(name: string, title: string, description: string, operations: string[]) {
  return define(
    name,
    title,
    description,
    Object.fromEntries(
      operations.map((operation) => [
        operation,
        async (a: Data, c: Context, items: Data[]) => {
          const previous = items[0]?.jobResult || items[0]
          const payload = {
            ...a,
            operation,
            revision: a.revision || previous?.revision,
            patch: a.patch ?? previous?.patch,
          }
          return pause(c, name, key(a.profile), payload, items, a.hours)
        },
      ])
    ),
    [field('profile', 'Runner profile', 'website', true)],
    undefined,
    '{"revision":"<commit>","path":"src/page.tsx"}',
    true
  )
}
export const Repository = runner(
  'repository',
  'Repository',
  'Inspect an approved local Git snapshot without altering the checkout.',
  ['inspect', 'read', 'search', 'diff']
)
export const CodingAgent = runner(
  'ai-coding-agent',
  'AI Coding Agent',
  'Generate a reviewable patch using a configured model or an exact replacement.',
  ['replace', 'propose', 'review']
)
export const BuildTest = runner(
  'build-test',
  'Build & Test',
  'Run a fixed test profile on an isolated snapshot with an optional patch.',
  ['test', 'build', 'lint', 'typecheck', 'integration']
)
export const BrowserAutomation = runner(
  'browser-automation',
  'Browser Automation',
  'Run a browser check on an approved site with a fixed interaction profile.',
  ['inspect', 'screenshot', 'compare', 'verify']
)
