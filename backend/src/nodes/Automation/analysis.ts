import { define, field, bounded, required, type Data } from './common'

function validUrl(url: string) {
  const u = new URL(required(url, 'page URL'))
  if (u.protocol !== 'https:' || u.username || u.password) throw Error('Use a public HTTPS page')
  u.hash = ''
  return u.href
}
export function rank(rows: Data[], previous: Data[] = [], settings: Data = {}) {
  const index = new Map(previous.map((p) => [p.url || p.page, p]))
  return rows
    .map((p) => {
      const url = validUrl(p.url || p.page)
      const clicks = Number(p.clicks ?? 0),
        impressions = Number(p.impressions ?? 0),
        position = Number(p.position ?? 0)
      if (![clicks, impressions, position].every((n) => Number.isFinite(n) && n >= 0) || clicks > impressions)
        throw Error('Invalid search metrics')
      const prior = index.get(url)
      const ctr = impressions ? (100 * clicks) / impressions : null
      const reasons: string[] = []
      if (p.noindex || /noindex/i.test(p.robots || '')) reasons.push('Check indexing before editing')
      if (p.title !== undefined && !p.title?.trim()) reasons.push('Missing title')
      if (p.description !== undefined && !p.description?.trim()) reasons.push('Missing description')
      if (prior && prior.clicks >= 10 && clicks <= prior.clicks * 0.7)
        reasons.push('Clicks down at least 30%')
      if (prior?.position && position >= Number(prior.position) + 2 && impressions >= 50)
        reasons.push('Ranking decline')
      if (impressions >= (settings.minImpressions ?? 100)) {
        if (ctr !== null && ctr < (settings.minCtr ?? 2)) reasons.push('Improve search snippet')
        if (position >= 4 && position <= 15) reasons.push('Ranking opportunity')
      }
      return {
        url,
        clicks,
        impressions,
        position,
        ctrPercent: ctr,
        reasons,
        clickDelta: prior ? clicks - prior.clicks : null,
        priority: reasons.length ? (reasons[0] === 'Ranking opportunity' ? 1 : 2) : 0,
      }
    })
    .sort((a, b) => b.priority - a.priority || b.impressions - a.impressions)
}
const rows = (items: Data[]) => items.flatMap((i) => i.rows ?? [i.jobResult ?? i])
export const SEOAnalysis = define(
  'seo-analysis',
  'SEO Analysis',
  'Rank opportunities, audit titles and compare page metrics without a model.',
  {
    rank: (a, _, items) => ({
      pages: rank(a.pages || rows(items), a.previous || items[0]?.previous, a).filter((p) => p.priority),
    }),
    compare: (a, _, items) => ({ pages: rank(a.pages || rows(items), a.previous || items[0]?.previous, a) }),
    audit: (a, _, items) => audit(a.pages || rows(items)),
  },
  [],
  undefined,
  '{"minImpressions":100,"minCtr":2}',
  true
)

function audit(pages: Data[]) {
  const titles = new Map<string, number>()
  for (const page of pages) {
    const title = page.title?.trim().toLowerCase()
    if (title) titles.set(title, (titles.get(title) || 0) + 1)
  }
  return {
    pages: pages.map((p) => {
      const url=validUrl(p.url||p.page)
      const internalLinks:string[]=[]
      const base = new URL(url)
      for (const link of p.links || []) {
        let target: URL
        try {
          target = new URL(link, base)
        } catch {
          continue // Skip malformed links without discarding the rest of the audit.
        }
        if (target.origin === base.origin) internalLinks.push(target.href)
      }
      return {url,missing:["title","description"].filter(k=>!p[k]?.trim()),duplicateTitle:(titles.get(p.title?.trim().toLowerCase())||0)>1,
        noindex:/noindex/i.test(p.robots||""),internalLinks:[...new Set(internalLinks)]}
    }),
  }
}
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
function similarity(a: Set<string>, b: Set<string>) {
  let common = 0
  for (const w of a) if (b.has(w)) common++
  return common / Math.max(1, a.size + b.size - common)
}
export function discover(sources: Data[], a: Data) {
  const audience = words(a.audience || '')
  const seen: Set<string>[] = (a.history || []).map((s: string) => words(s))
  const candidates = []
  for (const s of sources) {
    if (s.draft || s.private || s.published === false) continue
    const source = validUrl(s.url || s.html_url)
    const evidence = [
      s.title || s.name,
      ...String(s.text || s.body || s.description || '').split(/[\n]+|(?<=[.!?])\s+/),
    ]
    for (const line of evidence) {
      const topic = String(line || '')
        .trim()
        .replace(/^[-#* ]+/, '')
      if (topic.length < 8 || topic.length > 300) continue
      const terms = words(topic)
      if (!terms.size || seen.some((x) => similarity(x, terms) >= 0.7)) continue
      const relevance = audience.size
        ? Math.round((100 * [...audience].filter((t) => terms.has(t)).length) / audience.size)
        : 100
      if (relevance < Number(a.minScore || 0)) continue
      candidates.push({ topic, source, relevance, evidence: topic })
      seen.push(terms)
      if (seen.length > 2000) throw Error('Reduce the discovery batch')
    }
  }
  return candidates.sort((x, y) => y.relevance - x.relevance).slice(0, bounded(a.limit, 20, 100))
}
export const ContentDiscovery = define(
  'content-discovery',
  'Content Discovery',
  'Rank supplied public pages and releases by audience and remove previously used topics.',
  {
    discover: (a, _, items) => ({ topics: discover(a.sources || rows(items), a) }),
  },
  [field('audience', 'Audience keywords', 'language exams')],
  undefined,
  '{"history":["Previous post"],"minScore":20}',
  true
)
