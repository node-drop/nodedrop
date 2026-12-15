import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function verifyMarketplace(a, b, origin) {
  const search = async (account, query) => (await account.call('custom-nodes/marketplace/search?query=' + query)).packages
  const activate = (id, version) => a.call('custom-nodes/marketplace/install', { packageId: id, version })
  const pkg = {
    format: 'nodedrop-transform-v1', name: 'community-uppercase', version: '1.0.0', displayName: 'Uppercase',
    description: 'Transform row text.', source: 'return items.map(row => ({ text: row.text.toUpperCase() }));'
  }
  const input = { inputData: { main: [[{ json: { text: 'Example' } }]] } }
  const execute = 'nodes/' + pkg.name + '/execute'
  const upload = 'custom-nodes/transforms'
  assert.equal((await search(a, 'github'))[0].installed, false)
  await activate('github', '1.0.0')
  assert.equal((await search(a, 'github'))[0].installed, true)
  assert.equal((await search(b, 'github'))[0].installed, false)
  await a.call('custom-nodes/packages/github', null, [200], a.ws, 'DELETE')
  assert.equal((await search(a, 'github'))[0].installed, false)
  await a.call(upload, { ...pkg, name: 'delay' }, [400])
  await a.call(upload + '/validate', { ...pkg, source: 'return ( ;' }, [400])
  await a.call(upload + '/validate', pkg)
  assert.equal((await search(a, 'uppercase')).length, 0)
  await a.call(upload, pkg)
  await a.call(upload, { ...pkg, source: 'return items;' }, [400])
  assert.equal((await a.call(execute, input)).main[0].json.text, 'EXAMPLE')
  await b.call(execute, input, [403])
  assert.equal((await search(b, pkg.name)).length, 0)
  await a.call(upload, { ...pkg, version: '1.1.0', source: 'return items;' })
  assert.equal((await a.call(execute, input)).main[0].json.text, 'Example')
  await activate(pkg.name, '1.0.0')
  assert.equal((await a.call(execute, input)).main[0].json.text, 'EXAMPLE')
  await b.call(upload, { ...pkg, source: 'return [{ text: "independent" }];' })
  assert.equal((await b.call(execute, input)).main[0].json.text, 'independent')
  console.log('PASS isolated upload, version conflict, upgrade, rollback and separate workspace installations')
  await activate(pkg.name, '1.1.0')
  const flow = await a.call('workflows', {
    name: 'Transform check', active: false, nodes: [
      { id: 'start', type: 'manual-trigger', name: 'Start', parameters: {}, position: { x: 0, y: 0 } },
      { id: 'transform', type: pkg.name, name: 'Uppercase', parameters: {}, position: { x: 220, y: 0 } }
    ], connections: [{ id: 'edge', sourceNodeId: 'start', targetNodeId: 'transform', sourceOutput: 'main', targetInput: 'main' }]
  })
  const job = await a.call('executions', { workflowId: flow.id, triggerNodeId: 'start' })
  let result
  for (let i = 0; i < 50; i++) {
    await delay(250)
    result = await a.call('executions/' + job.executionId)
    if (!['QUEUED', 'RUNNING'].includes(result.status)) break
  }
  assert.equal(result.status, 'SUCCESS')
  assert.equal(result.nodeExecutions.length, 2)
  console.log('PASS isolated transform on the dedicated worker')
  if (process.argv.includes('--ui')) {
    const { chromium } = await import('./browser/node_modules/playwright/index.mjs')
    const browser = await chromium.launch({ channel: 'chromium', headless: true })
    const page = await browser.newPage()
    page.setDefaultTimeout(12000)
    try {
      await page.goto(origin + '/login')
      await page.getByPlaceholder('Enter your email').fill(a.email)
      await page.locator('input[type="password"]').fill(a.password)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await page.waitForURL(url => !url.pathname.startsWith('/login'))
      await page.goto(origin + '/workflows/' + flow.id)
      await page.getByRole('button', { name: 'Nodes', exact: true }).first().click()
      const marketplace = page.getByRole('tab', { name: 'Marketplace' })
      await marketplace.click()
      await page.getByPlaceholder('Search marketplace...').fill('GitHub')
      await page.getByRole('article').filter({ hasText: 'GitHub' }).first().getByRole('button', { name: 'Install', exact: true }).click()
      await page.getByRole('button', { name: 'Installed', exact: true }).first().waitFor()
      assert.equal((await search(a, 'github'))[0].installed, true)
      await page.getByPlaceholder('Search marketplace...').fill('uppercase')
      await page.getByLabel('Uppercase version').selectOption('1.0.0')
      await page.getByRole('button', { name: 'Switch version' }).click()
      await page.getByText('Uppercase 1.0.0 installed').waitFor()
      assert.equal((await a.call(execute, input)).main[0].json.text, 'EXAMPLE')
      await page.getByRole('tab', { name: 'Upload' }).click()
      await page.getByLabel('Transform package').setInputFiles({
        name: 'transform.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ ...pkg, version: '1.2.0', source: 'return items;' }))
      })
      await page.getByRole('button', { name: 'Install in workspace' }).click()
      await page.getByPlaceholder('Search installed nodes...').waitFor()
      assert.equal((await search(a, 'uppercase'))[0].installedVersion, '1.2.0')
      await page.goto(origin + '/custom-nodes')
      await page.getByText('v1.2.0', { exact: true }).waitFor()
      await page.getByRole('tab', { name: 'Create Node' }).click()
      const draft = page.getByLabel('Transform JSON')
      await draft.fill(JSON.stringify({ ...pkg, name: 'community-draft', displayName: 'Draft Example' }))
      await page.getByRole('button', { name: 'Validate Package' }).click()
      await page.getByText(/Package format and JavaScript syntax passed/).waitFor()
      assert.equal((await search(a, 'community-draft')).length, 0)
      await page.getByRole('button', { name: 'Install in workspace' }).click()
      const installed = page.getByRole('article').filter({ hasText: 'Draft Example' })
      await installed.waitFor()
      page.once('dialog', dialog => dialog.accept())
      await installed.getByRole('button', { name: 'Uninstall' }).click()
      await installed.waitFor({ state: 'detached' })
      assert.equal((await search(a, 'community-draft'))[0].installed, false)
      console.log('PASS Chromium marketplace, version switch, upload, create, validate, install and uninstall')
    } catch (error) {
      console.error('Browser step failed', new URL(page.url()).pathname, (await page.locator('body').innerText()).slice(0, 620))
      throw error
    } finally { await browser.close() }
  }
  await a.call('custom-nodes/packages/' + pkg.name, null, [200], a.ws, 'DELETE')
  await a.call(execute, input, [403])
  assert.equal((await b.call(execute, input)).main[0].json.text, 'independent')
}
