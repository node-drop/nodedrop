import { Router, type Request, type Response } from 'express'
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto'
import { requireAuth } from '../middleware/auth'
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from '../middleware/workspace'
import { key, query, put, json, read, digest } from '../nodes/Automation/records'
import { bounded, object, required, type Data } from '../nodes/Automation/common'
import { stopPausedRun } from '../services/execution/WaitLifecycle'
import type { WaitJobManager } from '../services/execution/WaitJobManager'

import { asyncHandler } from '../middleware/errorHandler'
const router = Router()
const live = `from automation_jobs j join scheduled_waits s on s.id=j.id join executions e on e.id=s.execution_id
where s.status='pending' and s.resume_at>now() and e.status='PAUSED' and e.workspace_id=j.workspace`

export function startAutomationDispatch(manager: WaitJobManager) {
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      await query(
        "update automation_jobs set status='failed',lease=null,result=$1,updated_at=now() where status='running' and lease_until<=now()",
        [json({ error: 'Runner lease expired. Review before retrying.' })]
      )
      const jobs = await query(
        'select j.id,j.status,s.execution_id ' +
          live +
          " and j.status in ('completed','failed','rejected','changes') order by j.updated_at limit 50"
      )
      for (const row of jobs) {
        try {
          if (row.status === 'completed') await manager.resumeWaitViaWebhook(row.id)
          else await stopPausedRun(row.execution_id, 'Automation ' + row.status, row.id)
        } catch {
          /* Pending records survive a transient queue outage. */
        }
      }
    } finally {
      busy = false
    }
  }
  return setInterval(() => {
    void tick().catch(() => console.warn('Automation dispatch unavailable'))
  }, 4000).unref()
}

function runner(req: Request) {
  const auth = req.get('authorization')
  if (!auth?.startsWith('Bearer ') || auth.length < 39) return
  const hash = createHash('sha256').update(auth.slice(7)).digest()
  const entries = JSON.parse(process.env.NODEDROP_RUNNERS || '[]')
  return entries.find(
    (r: Data) => /^[a-f0-9]{64}$/.test(r.sha256) && timingSafeEqual(hash, Buffer.from(r.sha256, 'hex'))
  ) as Data | undefined
}
router.post(
  '/runner/claim',
  asyncHandler(async (req: Request, res: Response) => {
    const config = runner(req)
    if (!config) return res.sendStatus(401)
    const policy = (await read(config.workspace, 'policy', 'default')) || {}
    if (policy.stopped) return res.json({ job: null })
    const lease = randomUUID()
    const [job] = await query(
      `update automation_jobs set status='running',lease=$3,lease_until=now()+interval '20 minutes',updated_at=now()
    where id=(select j.id ` +
        live +
        ` and j.workspace=$1 and j.kind<>'human-approval' and j.profile=any($2::text[])
    and j.status='pending' and not (j.kind=any($4::text[]))
    order by j.created_at for update of j skip locked limit 1) returning id,kind,profile,payload,lease`,
      [
        config.workspace,
        config.profiles.filter((s: string) => !policy.profiles?.length || policy.profiles.includes(s)),
        lease,
        policy.disabled || [],
      ]
    )
    res.json({ job: job || null })
  })
)
router.post(
  '/runner/finish',
  asyncHandler(async (req: Request, res: Response) => {
    const config = runner(req)
    if (!config) return res.sendStatus(401)
    const { id, lease, ok, result } = req.body
    const [row] = await query(
      `update automation_jobs set status=$4,result=$5,lease=null,updated_at=now()
    where workspace=$1 and id=$2 and lease=$3 and status='running' and lease_until>now() and profile=any($6::text[])
    and id in (select j.id ` +
        live +
        ') returning id',
      [
        config.workspace,
        id,
        lease,
        ok === true ? 'completed' : 'failed',
        json(object(result)),
        config.profiles,
      ]
    )
    res.sendStatus(row ? 200 : 409)
  })
)
router.use(requireAuth, requireWorkspace, requireWorkspaceRole(['OWNER', 'ADMIN', 'MEMBER']))
const admin = (req: WorkspaceRequest) => ['OWNER', 'ADMIN'].includes(req.workspace!.userRole)
router.get(
  '/',
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const w = req.workspace!.workspaceId
    const jobs = await query(
      `select j.id,j.kind,j.profile,j.payload,j.status,j.created_at,j.actor,j.result,s.execution_id,s.resume_at,s.status as wait_status
    from automation_jobs j join scheduled_waits s on s.id=j.id join executions e on e.id=s.execution_id
    where j.workspace=$1 and e.workspace_id=$1 and ($2 or (j.kind='human-approval' and j.profile=$3))
    order by (j.status='pending' and s.status='pending' and e.status='PAUSED') desc,j.created_at desc limit 100`,
      [w, admin(req), req.user!.id]
    )
    const records = admin(req)
      ? await query(
          `select r.collection,r.key,r.value,case when r.collection='goals' then
    (select count(*)::int from automation_records x where x.workspace=r.workspace and x.collection='receipts:'||r.key) end as progress
    from automation_records r where r.workspace=$1 and (r.collection in ('agents','policy','goals') or
    (r.collection='usage' and r.key=to_char(now() at time zone 'UTC','YYYY-MM-DD'))) order by r.collection,r.key`,
          [w]
        )
      : []
    res.json({ success: true, data: { jobs, records, admin: admin(req), user: req.user!.id, workspace: w } })
  })
)
router.post(
  '/decision',
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { id, decision, comment, hash } = req.body
    if (
      !['approved', 'rejected', 'changes'].includes(decision) ||
      typeof comment !== 'string' ||
      comment.length > 2000
    )
      return res.sendStatus(400)
    const [job] = await query(
      'select j.* ' +
        live +
        " and j.id=$1 and j.workspace=$2 and j.kind='human-approval' and j.status='pending'",
      [id, req.workspace!.workspaceId]
    )
    if (!job || job.payload.digest !== hash || digest(job.payload.action) !== hash) return res.sendStatus(409)
    if (job.profile === 'admins' ? !admin(req) : job.profile !== req.user!.id) return res.sendStatus(403)
    const [changed] = await query(
      `update automation_jobs set status=$3,actor=$4,result=$5,updated_at=now()
    where workspace=$1 and id=$2 and status='pending' returning id`,
      [
        req.workspace!.workspaceId,
        id,
        decision === 'approved' ? 'completed' : decision,
        req.user!.id,
        json({ decision, comment, hash }),
      ]
    )
    if (!changed) return res.sendStatus(409)
    res.json({ success: true })
  })
)
router.post(
  '/settings',
  requireWorkspaceRole(['ADMIN', 'OWNER']),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { collection, name, value } = req.body
    const v = object(value)
    const strings = (list: unknown) => (Array.isArray(list) ? list.map(key) : [])
    const data =
      collection === 'agents'
        ? {
            enabled: v.enabled === true,
            monthlyLimit: bounded(v.monthlyLimit, 1000, 1000000),
            instructions: required(v.instructions, 'instructions'),
            model: v.model ? key(v.model) : '',
            knowledge: String(v.knowledge || '').slice(0, 8000),
          }
        : collection === 'goals'
          ? { target: bounded(v.target, 1, 10000000) }
          : collection === 'policy'
            ? {
                stopped: v.stopped === true,
                disabled: strings(v.disabled),
                profiles: strings(v.profiles),
                dailyLimit: bounded(v.dailyLimit, 1000, 1000000),
              }
            : null
    if (!data) return res.sendStatus(400)
    await put(req.workspace!.workspaceId, collection, collection === 'policy' ? 'default' : key(name), data)
    res.json({ success: true })
  })
)
export default router
