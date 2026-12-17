import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
export async function verifyAutomations({
  a,
  account,
  origin,
  sql,
  literal,
  startHybrid,
  runnerKey,
  endpoint,
}) {
  const node = (type, parameters = {}, index = 0) => ({
    id: 'n' + index,
    name: type,
    type,
    parameters,
    position: { x: index * 250, y: 0 },
  })
  const workflow = async (list) => {
    const nodes = [node('manual-trigger'), ...list.map(([type, args], i) => node(type, args, i + 1))]
    const connections = nodes
      .slice(1)
      .map(({ id }, i) => ({
        id: 'edge' + i,
        sourceNodeId: nodes[i].id,
        targetNodeId: id,
        sourceOutput: 'main',
        targetInput: 'main',
      }))
    return (await a.call('workflows', { name: 'Automation drill', nodes, connections, active: false })).id
  }
  const run = async (workflowId) =>
    (await a.call('executions', { workflowId, triggerNodeId: 'n0', options: { useQueue: false } }))
      .executionId
  async function check(id, status) {
    for (let i = 0; i < 42; i++) {
      const data = await a.call('executions/' + id)
      if (data.status === status) return
      if (['ERROR', 'CANCELLED', 'SUCCESS'].includes(data.status)) break
      await delay(450)
    }
    throw Error(
      'Expected ' +
        status +
        ' got ' +
        sql('select status,error from executions where id=' + literal(id)) +
        ' ' +
        sql('select node_id,status,error from node_executions where execution_id=' + literal(id)),
    )
  }
  const f = await workflow([
    [
      'json',
      {
        mode: 'json',
        jsonData: JSON.stringify({
          rows: [{ page: 'https://example.com/', impressions: 210, clicks: 1, position: 5 }],
        }),
      },
    ],
    ['seo-analysis', { operation: 'rank' }],
    ['human-approval', { operation: 'review', title: 'Confirm SEO report' }],
    ['data-tables', { operation: 'upsert', table: 'Reports', key: 'seo' }],
  ])
  const first = await run(f)
  await check(first, 'PAUSED')
  const second = await run(f)
  await check(second, 'PAUSED')
  const jobs = (await a.call('automations')).jobs
  const job = jobs.find((j) => j.execution_id === first)
  assert.equal(job.payload.action.pages[0].priority, 2)
  const other = await account()
  assert.equal((await other.call('automations')).jobs.length, 0)
  const approve = { id: job.id, decision: 'approved', comment: 'test', hash: job.payload.digest }
  await other.call('automations/decision', approve, [409])
  await a.call('automations/decision', { ...approve, hash: 'wrong' }, [409])
  const reject = jobs.find((j) => j.execution_id === second)
  await a.call('automations/decision', { ...approve, id: reject.id, decision: 'rejected' })
  await check(second, 'ERROR')
  if (process.argv.includes('--ui')) {
    const { chromium } = await import('../scripts/automation-runner/node_modules/playwright-core/index.mjs')
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(18000)
      page.on('response', (res) => {
        if (res.status() >= 400) console.log('Browser HTTP', res.status(), new URL(res.url()).pathname)
      })
      page.on('pageerror', (err) => console.log('Browser script error', err.message.slice(0, 150)))
      await page.goto(origin + '/login')
      await page.getByPlaceholder('Enter your email').fill(a.email)
      await page.locator('input[type="password"]').fill(a.password)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await page.waitForURL((u) => !u.pathname.startsWith('/login'))
      await page.goto(origin + '/automations')
      await page.getByRole('button', { name: 'Approve and continue' }).click()
      await page.getByText('Decision recorded').first().waitFor()
      await page.getByRole('button', { name: 'Goals', exact: true }).click()
      await page.getByLabel('Name', { exact: true }).fill('Proof')
      await page.getByLabel('Name', { exact: true }).press('Tab')
      const pending = page.waitForResponse((response) =>
        response.url().endsWith('/api/automations/settings') && response.request().method() === 'POST'
      )
      await page.getByRole('button', { name: 'Save goal' }).click()
      assert.equal((await pending).status(), 200)
      await page.getByRole('button', { name: /Proof.*0 of 1 events/ }).waitFor()
      console.log('PASS browser approval and goal creation')
      const expected = {
        'seo-review': 6,
        'release-checks': 5,
        'business-report': 6,
        'editorial-plan': 4,
        'site-health': 5,
        'support-review': 6,
        'social-preview': 4,
        'campaign-progress': 4,
        'tested-change': 6,
      }
      for (const [id, count] of Object.entries(expected)) {
        await page.goto(origin + '/templates/' + id)
        await page.getByRole('button', { name: 'Use', exact: true }).click()
        await page.waitForURL((u) => u.searchParams.get('template') === id)
        await page.getByRole('button', { name: 'Start Building' }).click()
        await page.waitForURL((u) => u.pathname.endsWith('/edit'))
        const saved = await a.call('workflows/' + new URL(page.url()).pathname.split('/')[2])
        assert.equal(saved.nodes.length, count)
        assert.equal(saved.connections.length, count - 1)
        // Reopen the persisted graph so the template preview cannot satisfy this check.
        await page.reload()
        await page.waitForFunction(
          (ids) => {
            const nodes = document.querySelectorAll('.react-flow__node')
            return nodes.length === ids.length && [...nodes].every((n) => ids.includes(n.dataset.id))
          },
          saved.nodes.map((n) => n.id),
        )
        console.log('PASS', id, '→', count, 'editor nodes')
      }
    } finally {
      await browser.close()
    }
  } else await a.call('automations/decision', approve)
  await a.call('automations/decision', approve, [409])
  await check(first, 'SUCCESS')
  assert.equal(
    sql(
      "select count(*) from automation_records where collection='table:Reports' and value->'jobResult'->>'decision'='approved'",
    ),
    '1',
  )
  console.log(
    'PASS queued pause, workspace isolation, stale approval, rejection, duplicate prevention, resume and table write',
  )
  const partial = await a.call('executions/' + first + '/replay', { nodeId: 'n2', mode: 'only' })
  await check(partial.executionId, 'SUCCESS')
  assert.equal(
    sql('select count(*) from node_executions where execution_id=' + literal(partial.executionId)),
    '1',
  )
  await a.call('executions/' + first + '/replay', { nodeId: 'n2', mode: 'from' }, [409])
  await other.call('executions/' + first + '/replay', { nodeId: 'n2', mode: 'only' }, [404])
  console.log('PASS saved input replay and write exclusion')
  await startHybrid()
  const third = await run(f)
  await check(third, 'PAUSED')
  const next = (await a.call('automations')).jobs.find((j) => j.execution_id === third)
  await a.call('automations/decision', { ...approve, id: next.id })
  await check(third, 'SUCCESS')
  console.log('PASS direct approval')
  const remote = async (op, payload = {}, token = runnerKey) =>
    fetch(endpoint() + '/api/automations/runner/' + op, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(payload),
    })
  const r = await workflow([
    ['repository', { profile: 'fixture', operation: 'inspect' }],
    ['data-tables', { operation: 'upsert', table: 'Reports', key: 'revision' }],
  ])
  const runnerId = await run(r)
  await check(runnerId, 'PAUSED')
  assert.equal((await remote('claim', {}, 'invalid')).status, 401)
  const claims = await Promise.all([remote('claim'), remote('claim')])
  const jobsClaimed = (await Promise.all(claims.map((r) => r.json()))).filter((x) => x.job)
  assert.equal(jobsClaimed.length, 1)
  const task = jobsClaimed[0].job
  assert.equal(task.kind, 'repository')
  const completion = { id: task.id, lease: task.lease, result: { revision: 'a'.repeat(40) }, ok: true }
  assert.equal((await remote('finish', { ...completion, lease: 'wrong' })).status, 409)
  assert.equal((await remote('finish', completion)).status, 200)
  assert.equal((await remote('finish', completion)).status, 409)
  await check(runnerId, 'SUCCESS')
  console.log('PASS scoped claim, concurrency, lease validation and runner handoff')
  await a.call('automations/settings', { collection: 'goals', name: 'Posts', value: { target: 2 } })
  const g = await workflow([['data-tables', { operation: 'progress', table: 'Posts', key: 'post-1' }]])
  await Promise.all([run(g), run(g)].map(async (id) => check(await id, 'SUCCESS')))
  assert.equal((await a.call('automations')).records.find((r) => r.key === 'Posts').progress, 1)
  console.log('PASS deduplicated goal progress')
}
