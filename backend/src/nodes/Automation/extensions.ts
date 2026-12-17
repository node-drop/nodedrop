import type { NodeDefinition, NodeProperty } from '../../types/node.types'
import { load } from 'cheerio'
import { field, object, required, token, request, type Context, type Data } from './common'
import { repoUrl, segment, sha, reserve } from './delivery'
import { profileFor } from './records'

export function metadata(html: string, url?: string) {
  const $ = load(html)
  const meta = (name: string) =>
    $('meta[name="' + name + '"]')
      .first()
      .attr('content') || ''
  const title = $('title').first().text().trim()
  const structuredData = $('script[type="application/ld+json"]')
    .map((_, el) => $(el).text())
    .get()
  $('script,style,noscript').remove()
  return {
    url,
    title,
    description: meta('description'),
    robots: meta('robots'),
    canonical: $('link[rel="canonical"]').attr('href'),
    headings: $('h1,h2,h3')
      .map((_, el) => $(el).text().trim())
      .get(),
    links: $('a[href]')
      .map((_, el) => $(el).attr('href'))
      .get(),
    structuredData,
    text: $('body').text().replace(/\s+/g, ' ').trim().slice(0, 20000),
  }
}
const ghOps: Record<string, string> = {
  readFile: 'Read file',
  checkRuns: 'Get checks',
  releases: 'List releases',
  reviewChange: 'Prepare branch and commit',
  submitChange: 'Commit approved change',
  reviewMerge: 'Prepare verified merge',
  submitMerge: 'Merge approved commit',
}
function filePath(path: string) {
  return required(path, 'file path')
    .split('/')
    .map((part) => {
      if (!part || part === '.' || part === '..' || part.includes('\\')) throw Error('Invalid file path')
      return encodeURIComponent(part)
    })
    .join('/')
}
async function github(op: string, ctx: Context, input: Data) {
  const a = object(ctx.getNodeParameter('change'))
  const owner = segment(ctx.getNodeParameter('owner')),
    repo = segment(ctx.getNodeParameter('repo'))
  const base = repoUrl({ owner, repo })
  const secret = await token(ctx, 'github')
  if (op === 'releases') return { rows: await request(base + '/releases', secret) }
  if (op === 'checkRuns') return request(base + '/commits/' + sha(a.sha) + '/check-runs', secret)
  if (op === 'readFile') {
    const f = await request(
      base + '/contents/' + filePath(a.path) + '?ref=' + encodeURIComponent(a.ref || 'HEAD'),
      secret
    )
    if (f.encoding !== 'base64' || !f.content) throw Error('Expected an encoded file')
    return { path: f.path, blob: f.sha, text: Buffer.from(f.content, 'base64').toString('utf8') }
  }
  if (op === 'reviewChange') {
    const result = input.jobResult || input
    const patch = result.patch
    if (!patch || result.status !== 'passed') throw Error('Use a passing Build & Test result with a patch')
    return {
      kind: 'commit',
      owner,
      repo,
      branch: segment(a.branch),
      base: segment(a.base || 'main'),
      revision: sha(result.revision),
      patch,
      message: required(a.message, 'commit message'),
    }
  }
  if (op === 'reviewMerge') {
    const number = Number(a.number)
    if (!Number.isSafeInteger(number) || number <= 0) throw Error('Expected PR number')
    const pr = await request(base + '/pulls/' + number, secret)
    return { kind: 'merge', owner, repo, number, sha: sha(pr.head.sha), base: pr.base.ref, title: pr.title }
  }
  const { jobId, jobResult: _jobResult, _resumedAt, _resumedVia, _waitId, _webhookData, ...action } = input
  if (action.owner !== owner || action.repo !== repo) throw Error('Repository changed')
  if (op === 'submitMerge' && action.kind === 'merge') {
    const path = base + '/pulls/' + segment(String(action.number))
    const pr = await request(path, secret)
    if (
      pr.head.sha !== sha(action.sha) ||
      pr.base.ref !== action.base ||
      pr.draft ||
      pr.state !== 'open' ||
      pr.mergeable !== true
    )
      throw Error('Pull request is stale or not mergeable')
    await reserve(ctx, jobId, action)
    const result = await request(path + '/merge', secret, { sha: action.sha }, 'PUT')
    if (result.merged !== true) throw Error('Merge unconfirmed')
    return result
  }
  if (op === 'submitChange' && action.kind === 'commit') {
    const head = await request(base + '/git/ref/heads/' + segment(action.base), secret)
    if (head.object.sha !== sha(action.revision)) throw Error('Rebuild from the current branch')
    const path = base + '/contents/' + filePath(action.patch.path)
    const file = await request(path + '?ref=' + action.revision, secret)
    const { createHash } = await import('node:crypto')
    if (
      !file.content ||
      createHash('sha256').update(Buffer.from(file.content, 'base64')).digest('hex') !==
        action.patch.beforeHash
    )
      throw Error('Original file changed')
    const branch = segment(action.branch)
    await reserve(ctx, jobId, action)
    await request(base + '/git/refs', secret, { ref: 'refs/heads/' + branch, sha: action.revision })
    const update = await request(
      path,
      secret,
      {
        message: action.message,
        content: Buffer.from(action.patch.after).toString('base64'),
        sha: file.sha,
        branch,
      },
      'PUT'
    )
    return { branch, sha: update.commit.sha }
  }
  throw Error('Unexpected approved action')
}

// Extend at the official catalog boundary so package sync cannot overwrite these operations.
export function extendOfficial(node: NodeDefinition): NodeDefinition {
  if (!['github', 'html', 'ai-agent'].includes(node.name) || !Array.isArray(node.properties)) return node
  const isAgent = node.name === 'ai-agent'
  const extra = node.name === 'html' ? { pageMetadata: 'Page metadata' } : ghOps
  const props: NodeProperty[] = node.properties.map((p) =>
    p.name === 'operation'
      ? {
          ...p,
          options: [...(p.options || []), ...Object.entries(extra).map(([value, name]) => ({ name, value }))],
        }
      : p
  )
  if (node.name === 'github') {
    for (const i of ['owner', 'repo']) {
      const index = props.findIndex((p) => p.name === i)
      if (index !== -1) props[index] = { ...props[index], displayOptions: undefined }
    }
  }
  if (isAgent) props.unshift(field('agentProfile', 'Workspace agent profile', 'Optional saved profile'))
  if (node.name === 'github')
    props.push({
      name: 'change',
      displayName: 'Revision settings',
      type: 'json',
      default: '{}',
      displayOptions: { show: { operation: Object.keys(ghOps) } },
      description: 'File path and ref, sha, PR number or new branch, base and message.',
    })
  if (node.name === 'html')
    props.push({
      ...field('pageUrl', 'Page URL', 'https://example.com'),
      displayOptions: { show: { operation: ['pageMetadata'] } },
    })
  return {
    ...node,
    properties: props,
    async execute(data) {
      const op = this.getNodeParameter('operation')
      if (isAgent && this.getNodeParameter('agentProfile')) {
        const p = await profileFor(this, this.getNodeParameter('agentProfile'))
        const inner = Object.create(this)
        inner.getNodeParameter = (name: string, i?: number) =>
          name === 'systemPrompt'
            ? [p.instructions, p.knowledge, this.getNodeParameter(name, i)].filter(Boolean).join('\n')
            : this.getNodeParameter(name, i)
        return node.execute.call(inner, data)
      }
      const items = this.extractJsonData(this.normalizeInputItems(data.main || []))
      if (node.name === 'html' && op === 'pageMetadata') {
        return [
          {
            main: items.map((item, i) => {
              const source = this.getNodeParameter('inputField', i)
              const html = item[source] ?? source ?? item.html
              if (typeof html !== 'string' || !html.includes('<')) throw Error('Expected HTML input')
              return { json: metadata(html, this.getNodeParameter('pageUrl', i) || item.url) }
            }),
          },
        ]
      }
      if (node.name === 'github' && Object.hasOwn(ghOps, op)) {
        if (items.length > 1) throw Error('Use one repository operation per invocation')
        return [{ main: [{ json: await github(op, this, items[0] || {}) }] }]
      }
      return node.execute.call(this, data)
    },
  }
}
