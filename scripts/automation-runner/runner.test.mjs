import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { createServer } from 'node:http'
import { execute } from './runner.mjs'
test('pinned patch and isolated build leave source untouched', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nd-fixture-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, windowsHide: true })
    git('init', '-q')
    const file = join(root, 'test.js')
    writeFileSync(file, "console.log('old')")
    git('add', 'test.js')
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture')
    const profiles = {
      demo: {
        root,
        files: ['test.js'],
        allow: ['repository.inspect', 'repository.read', 'ai-coding-agent.replace', 'build-test.test'],
        image: 'node:24-bookworm-slim',
        commands: { test: ['node', 'test.js'] },
      },
    }
    const run = (kind, payload) => execute({ kind, profile: 'demo', payload }, profiles)
    const { revision } = await run('repository', { operation: 'inspect' })
    await assert.rejects(run('repository', { operation: 'read', path: '../secret' }))
    await assert.rejects(run('repository', { operation: 'read', revision: 'stale', path: 'test.js' }))
    const { patch } = await run('ai-coding-agent', {
      operation: 'replace',
      path: 'test.js',
      revision,
      before: 'old',
      after: 'new',
    })
    assert.equal((await run('build-test', { operation: 'test', revision, patch })).log.trim(), 'new')
    assert.equal(readFileSync(file, 'utf8'), "console.log('old')")
  } finally {
    if (dirname(root) === resolve(tmpdir())) rmSync(root, { recursive: true, force: true })
  }
})
test('browser validates rendered text and saves a screenshot', async () => {
  const server = createServer((_, res) =>
    res.end(
      '<title>NodeDrop</title><meta name="robots" content="noindex"><link rel="canonical" href="/page">' +
        '<body>Loading<script>document.body.innerText="Ready"</script></body>',
    ),
  )
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const profiles = {
      demo: {
        url: 'http://127.0.0.1:' + server.address().port,
        allow: ['browser-automation.verify', 'browser-automation.screenshot'],
      },
    }
    const run = (operation) =>
      execute(
        { profile: 'demo', kind: 'browser-automation', payload: { operation, expected: 'Ready' } },
        profiles,
      )
    const result = await run('verify')
    assert.equal(result.verified, true)
    assert.equal(result.robots, 'noindex')
    assert.equal(result.canonical, profiles.demo.url + '/page')
    assert.match((await run('screenshot')).image, /^data:image/)
  } finally {
    server.close()
  }
})
