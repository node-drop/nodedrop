import { define, field, object, required, token, request, type Context, type Data } from './common'
import { digest, query, scope, permit, put } from './records'

export async function reserve(ctx: Context, jobId: string, action: Data) {
  const w = scope(ctx)
  const [job] = await query(
    `select payload from automation_jobs j join scheduled_waits s on j.id=s.id
    where j.workspace=$1 and j.id=$2 and j.status='completed' and j.kind='human-approval'
    and s.execution_id=$3 and s.status='resumed' and s.resume_at>now() and j.result->>'decision'='approved'`,
    [w, required(jobId, 'approval job ID'), ctx.executionId]
  )
  if (!job || job.payload.digest !== digest(action))
    throw Error('Approval missing, expired or action changed')
  await permit(ctx, action.kind)
  if (!(await put(w, 'submitted', jobId, { hash: digest(action) }, true)))
    throw Error('Already submitted. Check the provider before retrying.')
}
async function social(c: Context, name: string, args: Data) {
  const endpoint = 'https://getsocialmcp.com/mcp',
    secret = await token(c, 'bearerToken')
  const headers: Record<string, string> = { Accept: 'application/json, text/event-stream' }
  const init = await request(
    endpoint,
    secret,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'NodeDrop', version: '1' },
      },
    },
    'POST',
    headers,
    (r) => {
      const session = r.headers.get('mcp-session-id')
      if (session) headers['Mcp-Session-Id'] = session
    }
  )
  if (!init.result?.capabilities?.tools) throw Error('MCP negotiation failed')
  headers['MCP-Protocol-Version'] = init.result.protocolVersion
  const ack = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { ...headers, Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  })
  await ack.body?.cancel()
  if (!ack.ok) throw Error('MCP initialization failed')
  const rpc = await request(
    endpoint,
    secret,
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } },
    'POST',
    headers
  )
  if (rpc.id !== 2 || rpc.error || !rpc.result || rpc.result.isError)
    throw Error('GetSocialMCP rejected ' + name)
  return (
    rpc.result.structuredContent ??
    JSON.parse(
      rpc.result.content
        .filter((p: Data) => p.type === 'text')
        .map((p: Data) => p.text)
        .join('\n')
    )
  )
}
async function preview(c: Context, args: Data) {
  if (args.account_ids?.length !== 1 || !Array.isArray(args.account_ids) || !args.text)
    throw Error('Choose one account and supply text')
  if (Object.keys(args).some((k) => !['text', 'media_ids', 'account_ids', 'scheduled_at'].includes(k)))
    throw Error('Unsupported posting option')
  if (args.scheduled_at && !(Date.parse(args.scheduled_at) > Date.now()))
    throw Error('Select a future posting time')
  const check = await social(c, 'check_post', args)
  if (
    check.plan?.fits !== true ||
    check.networks?.length !== 1 ||
    check.networks[0].ok !== true ||
    check.networks[0].accountId !== args.account_ids[0]
  )
    throw Error('Post failed destination or plan validation')
  return { kind: 'create_post', args, network: check.networks[0].network }
}
export const GetSocial = define(
  'getsocialmcp',
  'GetSocialMCP',
  'Read posts, upload media or preview a post. Connect preview → Human Approval → submit to publish or schedule.',
  {
    accounts: (_, c) => social(c, 'get_account', {}),
    calendar: (a, c) => social(c, 'list_posts', a),
    async status(a, c) {
      const id = required(a.post_id, 'post ID')
      const result = await social(c, 'get_post', { post_id: id })
      if (result.id !== id) throw Error('Unexpected provider receipt')
      return result
    },
    uploadImage: async (a, c) => {
      await permit(c, 'upload_image')
      return social(c, 'upload_image', a)
    },
    preview: (a, c) => preview(c, a),
    async submit(_, c, [input]) {
      const action = await preview(c, object(input.args))
      await reserve(c, input.jobId, action)
      const result = await social(c, 'create_post', {
        ...action.args,
        idempotency_key: 'nd-' + digest(input.jobId),
      })
      if (
        !result.id ||
        !result.status ||
        result.networks?.length !== 1 ||
        result.networks[0].network !== action.network ||
        result.parts?.length !== 1 ||
        result.parts[0] !== action.args.text ||
        result.also_created?.length ||
        (action.args.scheduled_at && Date.parse(result.scheduled_at) !== Date.parse(action.args.scheduled_at))
      )
        throw Error('Unexpected receipt. Reconcile with the provider before retrying.')
      return result
    },
  },
  [],
  'bearerToken',
  '{"account_ids":["account"],"text":"Example","scheduled_at":"2030-01-01T10:00:00Z"}'
)
export function segment(s: unknown) {
  if (typeof s !== 'string' || !/^[-a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(s))
    throw Error('Invalid provider identifier')
  return s
}
export function sha(value: string) {
  if (!/^[a-f0-9]{40}$/i.test(value)) throw Error('Expected full Git commit SHA')
  return value.toLowerCase()
}
export function repoUrl(a: Data) {
  return 'https://api.github.com/repos/' + segment(a.owner) + '/' + segment(a.repo)
}
export function deployments(provider: string, data: Data, a: Data) {
  const raw =
    provider === 'coolify' ? data.deployments : provider === 'github' ? data.workflow_runs : data.result
  if (!Array.isArray(raw)) throw Error('Invalid deployment history')
  const rows = []
  for (const r of raw) {
    const meta = r.deployment_trigger?.metadata ?? r.build_trigger_metadata ?? {}
    if (provider === 'pages' && (r.environment !== 'production' || meta.commit_dirty)) continue
    if (r.pull_request_id || r.restart_only || r.pull_request?.pull_request_url || r.event === 'pull_request')
      continue
    if (provider !== 'coolify' && (meta.branch ?? r.head_branch) !== (a.branch || 'main')) continue
    const commit = r.commit || meta.commit_hash || r.head_sha
    const status = r.latest_stage?.status || r.conclusion || r.build_outcome || r.status
    const success =
      ['success', 'finished'].includes(status) &&
      (provider !== 'workers' ||
        (r.status === 'stopped' && !!(meta.deploy_command || r.trigger?.deploy_command)))
    rows.push({
      id: r.id || r.deployment_uuid || r.build_uuid,
      status,
      commit,
      success,
      created: r.created_at || r.created_on,
    })
  }
  rows.sort((a, b) => Date.parse(b.created) - Date.parse(a.created))
  const latest = rows[0]
  return { rows, matched: !!(a.sha && latest?.success && sha(a.sha) === latest.commit) }
}
async function monitor(p: string, a: Data, c: Context) {
  const id = segment(a.target)
  let url: string
  if (p === 'coolify') {
    const origin = new URL(required(process.env.NODEDROP_COOLIFY_ORIGIN, 'server-configured Coolify origin'))
    if (origin.protocol !== 'https:') throw Error('Coolify needs HTTPS')
    url = origin.origin + '/api/v1/deployments/applications/' + id + '?take=10'
  } else if (p === 'github') url = repoUrl(a) + '/actions/workflows/' + id + '/runs'
  else
    url =
      'https://api.cloudflare.com/client/v4/accounts/' +
      segment(a.account) +
      '/' +
      (p === 'pages'
        ? 'pages/projects/' + id + '/deployments?env=production'
        : 'builds/workers/' + id + '/builds')
  return deployments(p, await request(url, await token(c, 'bearerToken')), a)
}
function dispatch(a: Data) {
  return {
    kind: 'dispatch',
    owner: segment(a.owner),
    repo: segment(a.repo),
    target: segment(a.target),
    ref: segment(a.ref || 'main'),
    sha: sha(a.sha),
  }
}
export const Deployment = define(
  'deployment',
  'Deployment',
  'Check deployment history and exact commits. Dispatch a SHA-aware GitHub Actions deploy or rollback after approval.',
  {
    coolify: (a, c) => monitor('coolify', a, c),
    cloudflarePages: (a, c) => monitor('pages', a, c),
    cloudflareWorkers: (a, c) => monitor('workers', a, c),
    githubActions: (a, c) => monitor('github', a, c),
    prepareDispatch: (a) => dispatch(a),
    async dispatch(_, c, [input]) {
      const action = dispatch(input)
      const credential = await token(c, 'bearerToken')
      await reserve(c, input.jobId, action)
      return request(repoUrl(action) + '/actions/workflows/' + action.target + '/dispatches', credential, {
        ref: action.ref,
        inputs: { sha: action.sha },
      })
    },
  },
  [
    field('target', 'Application, project or workflow ID', 'deploy.yml'),
    field('sha', 'Expected commit', 'Full Git SHA'),
  ],
  'bearerToken',
  '{"owner":"org","repo":"project","branch":"main"}'
)
