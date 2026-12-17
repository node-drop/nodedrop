import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const hash = (v) => createHash('sha256').update(v).digest('hex')
function run(file, args, cwd, extra = {}) {
  return execFileSync(file, args, {
    cwd,
    timeout: 30000,
    maxBuffer: 1024 * 1024 * 4,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    ...extra,
  })
}
function fileName(p) {
  if (
    typeof p !== 'string' ||
    !p ||
    p.includes('\\') ||
    p
      .split('/')
      .some(
        (part) =>
          !part || part === '.' || part === '..' || part.toLowerCase() === '.git' || /[:*\0]/.test(part),
      )
  )
    throw Error('Invalid profile path')
  return p
}
function snapshot(profile, payload) {
  const git = (...args) => run('git', ['--no-optional-locks', ...args], profile.root)
  const revision = git('rev-parse', '--verify', '--end-of-options', (profile.ref || 'HEAD') + '^{commit}')
    .toString()
    .trim()
  if (payload.revision && payload.revision !== revision) throw Error('Revision changed. Rebuild the proposal')
  const files = new Map()
  let size = 0
  for (const path of profile.files) {
    fileName(path)
    const raw = git('show', revision + ':' + path)
    if ((size += raw.length) > 40000000) throw Error('Snapshot too large')
    files.set(path, raw)
  }
  return { files, revision }
}
function select(files, path) {
  const body = files.get(path)
  if (!body || body.includes(0) || body.length > 100000)
    throw Error('Select an approved text file under 100 KB')
  return body.toString('utf8')
}
async function propose(profile, a, source) {
  if (a.operation === 'replace') {
    if (
      typeof a.before !== 'string' ||
      !a.before ||
      source.split(a.before).length !== 2 ||
      typeof a.after !== 'string'
    )
      throw Error('Expected one exact match')
    return source.replace(a.before, () => a.after)
  }
  const model = profile.model
  if (!model || !model.endpoint || !model.name) throw Error('No model configured')
  const url = new URL(model.endpoint)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
    throw Error('Model requires HTTPS')
  const prompt =
    a.operation === 'review'
      ? 'Review the file and give concise findings.'
      : 'Return only the complete revised file. No markdown fences or commentary.'
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    headers: {
      'Content-Type': 'application/json',
      ...(model.keyEnv ? { Authorization: 'Bearer ' + process.env[model.keyEnv] } : {}),
    },
    body: JSON.stringify({
      model: model.name,
      messages: [
        { role: 'system', content: prompt },
        { role: 'user', content: JSON.stringify({ task: a.task, source }) },
      ],
    }),
  })
  if (!response.ok) throw Error('Model request failed')
  const text = (await response.json()).choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text || text.length > 100000 || text.startsWith('\x60\x60\x60'))
    throw Error('Unexpected model output')
  return text
}
async function browser(profile, a) {
  const { chromium } = await import('playwright-core')
  const target = new URL(profile.url)
  if (!['https:', 'http:'].includes(target.protocol)) throw Error('Invalid profile URL')
  const client = await chromium.launch({
    channel: profile.channel || 'chrome',
    headless: true,
    chromiumSandbox: true,
  })
  try {
    const page = await client.newPage({
      viewport: profile.viewport || { width: 1280, height: 800 },
      serviceWorkers: 'block',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === target.origin ? route.continue() : route.abort(),
    )
    const response = await page.goto(target.href, { waitUntil: 'domcontentloaded' })
    if (!response?.ok()) throw Error('Page failed')
    for (const step of profile.steps || []) {
      const loc = page.locator(step.selector)
      if (step.action === 'fill') await loc.fill(step.text)
      else if (step.action === 'click') await loc.click()
      else await loc.waitFor({ state: 'visible' })
    }
    const text = await page.locator(profile.selector || 'body').innerText()
    const result = {
      url: page.url(),
      status: response.status(),
      title: await page.title(),
      robots: await page.evaluate(() => document.querySelector('meta[name="robots" i]')?.content || ''),
      canonical: await page.evaluate(() => document.querySelector('link[rel="canonical" i]')?.href || null),
      description: await page
        .locator('meta[name="description"]')
        .first()
        .getAttribute('content', { timeout: 1200 })
        .catch(() => null),
      text: text.slice(0, 8000),
      errors: errors.slice(0, 20),
      links: await page.locator('a[href]').evaluateAll((els) => els.slice(0, 100).map((e) => e.href)),
    }
    if (a.operation === 'verify') {
      if (!a.expected && !a.title && !a.description) throw Error('Set expected text, title or description')
      if (
        (a.expected && !text.includes(a.expected)) ||
        (a.title && result.title !== a.title) ||
        (a.description && result.description !== a.description)
      )
        throw Error('Page verification failed')
      result.verified = true
    }
    if (['screenshot', 'compare'].includes(a.operation)) {
      const buffer = await page.screenshot({ type: 'jpeg', quality: 65 })
      result.sha256 = hash(buffer)
      if (a.operation === 'compare') result.matches = result.sha256 === a.baseline
      if (buffer.length < 120000) result.image = 'data:image/jpeg;base64,' + buffer.toString('base64')
      if (profile.artifacts) {
        mkdirSync(profile.artifacts, { recursive: true })
        writeFileSync(join(profile.artifacts, result.sha256 + '.jpg'), buffer)
      }
    }
    return result
  } finally {
    await client.close()
  }
}
export async function execute(job, profiles) {
  if (!Object.hasOwn(profiles, job.profile)) throw Error('Unknown profile')
  const p = profiles[job.profile],
    a = job.payload
  if (!p.allow?.includes(job.kind + '.' + a.operation)) throw Error('Operation not allowed')
  if (job.kind === 'browser-automation') return browser(p, a)
  const { revision, files } = snapshot(p, a)
  const path = a.path
  if (job.kind === 'repository') {
    if (a.operation === 'inspect') return { revision, files: [...files.keys()] }
    if (a.operation === 'read') return { revision, path, text: select(files, path) }
    if (a.operation === 'search')
      return { revision, matches: [...files].filter(([, v]) => v.includes(String(a.query))).map(([k]) => k) }
    if (a.operation === 'diff' && /^[a-f0-9]{40}$/.test(a.base))
      return {
        revision,
        diff: run(
          'git',
          [
            '--literal-pathspecs',
            'diff',
            '--no-ext-diff',
            '--no-textconv',
            a.base,
            revision,
            '--',
            ...p.files.map(fileName),
          ],
          p.root,
        )
          .toString()
          .slice(0, 90000),
      }
    throw Error('Invalid repository operation')
  }
  if (job.kind === 'ai-coding-agent') {
    const before = select(files, path)
    const after = await propose(p, a, before)
    if (a.operation === 'review') return { revision, review: after }
    if (!after || after === before || after.length > 100000) throw Error('No usable change')
    return { revision, patch: { path, beforeHash: hash(before), after }, before }
  }
  const plan = p.commands?.[a.operation]
  if (job.kind !== 'build-test' || !Array.isArray(plan) || !plan.length || !p.image)
    throw Error('Missing test profile')
  if (a.patch) {
    const original = select(files, a.patch.path)
    if (hash(original) !== a.patch.beforeHash || typeof a.patch.after !== 'string')
      throw Error('Patch does not match the authorized source')
    files.set(a.patch.path, Buffer.from(a.patch.after))
  }
  const dir = mkdtempSync(join(tmpdir(), 'nd-test-'))
  const name = 'nd-test-' + randomUUID()
  try {
    for (const [k, v] of files) {
      const target = join(dir, fileName(k))
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, v)
    }
    // Only the operator's fixed image and command are accepted. No host credentials or Docker socket.
    const output = run(
      'docker',
      [
        'run',
        '--rm',
        '--pull=never',
        '--name',
        name,
        '--network=none',
        '--cap-drop=ALL',
        '--security-opt=no-new-privileges',
        '--read-only',
        '--user=65534:65534',
        '--pids-limit=128',
        '--cpus=1',
        '--memory=1g',
        '--mount',
        'type=bind,source=' + dir + ',target=/src,readonly',
        '--tmpfs',
        '/tmp:rw,size=512m,mode=1777',
        '-w',
        '/tmp',
        p.image,
        'sh',
        '-ec',
        'cp -R /src/. /tmp/ && exec "$@"',
        'run',
        ...plan,
      ],
      dir,
      { timeout: 300000 },
    )
    return { revision, status: 'passed', patch: a.patch, log: output.toString().slice(-8000) }
  } finally {
    try {
      run('docker', ['rm', '-f', name], dir)
    } catch {}
    if (dirname(resolve(dir)) === resolve(tmpdir())) rmSync(dir, { recursive: true, force: true })
  }
}
async function main() {
  const cfg = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const origin = new URL(cfg.server)
  if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(origin.hostname))
    throw Error('Runner requires HTTPS or loopback')
  if (!process.env.NODEDROP_RUNNER_TOKEN) throw Error('Missing runner token')
  async function send(action, body) {
    const r = await fetch(origin.origin + '/api/automations/runner/' + action, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + process.env.NODEDROP_RUNNER_TOKEN,
      },
      body: JSON.stringify(body),
    })
    if (!r.ok) throw Error('Runner endpoint returned ' + r.status)
    return r
  }
  while (true) {
    try {
      const { job } = await (await send('claim', {})).json()
      if (job) {
        let ok = true,
          result
        try {
          result = await execute(job, cfg.profiles)
        } catch (e) {
          ok = false
          result = {
            error: e.status
              ? 'Profile command failed with exit ' + e.status
              : 'Profile failed. Inspect runner configuration and inputs.',
          }
          console.error(job.id, result.error)
        }
        await send('finish', { id: job.id, lease: job.lease, ok, result })
      }
    } catch {
      console.error('Could not exchange job. Check runner permissions and connectivity.')
    }
    await sleep(3500)
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main()
