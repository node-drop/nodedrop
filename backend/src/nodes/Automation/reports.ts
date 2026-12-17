import { define, field, request, token, required, bounded, object, type Context, type Data } from './common'

function dates(a: Data) {
  const day = (offset: number) => new Date(Date.now() - 86400000 * offset).toISOString().slice(0, 10)
  const startDate = a.startDate || day(30),
    endDate = a.endDate || day(3)
  for (const s of [startDate, endDate])
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || new Date(s).toISOString().slice(0, 10) !== s)
      throw Error('Use ISO dates YYYY-MM-DD')
  if (startDate > endDate) throw Error('Invalid date range')
  return { startDate, endDate }
}
const gsc = 'https://www.googleapis.com/webmasters/v3/sites'
async function search(a: Data, c: Context, dimensions: string[]) {
  const site = required(a.site, 'site URL or sc-domain property')
  const range = dates(a),
    rowLimit = bounded(a.limit, 1000, 25000)
  const data = await request(
    gsc + '/' + encodeURIComponent(site) + '/searchAnalytics/query',
    await token(c, 'googleOAuth2'),
    {
      ...range,
      dimensions,
      rowLimit,
      startRow: a.offset ?? 0,
      type: a.type || 'web',
      dimensionFilterGroups: a.dimensionFilterGroups,
    }
  )
  const rows = (data.rows || []).map((r: Data) => ({
    ...r,
    ...Object.fromEntries(dimensions.map((k, i) => [k, r.keys[i]])),
  }))
  return { site, ...range, rows, mayHaveMore: rows.length === rowLimit }
}
const dateFields = [
  field('startDate', 'Start date', 'YYYY-MM-DD'),
  field('endDate', 'End date', 'YYYY-MM-DD'),
]
export const SearchConsole = define(
  'google-search-console',
  'Google Search Console',
  'Read property metrics and inspect indexing.',
  {
    pages: (a, c) => search(a, c, ['page']),
    queries: (a, c) => search(a, c, ['query']),
    performance: (a, c) => search(a, c, a.dimensions || ['page', 'query']),
    async compare(a, c) {
      const current = await search(a, c, ['page'])
      const previous = await search(
        {
          ...a,
          startDate: required(a.previousStart, 'previousStart'),
          endDate: required(a.previousEnd, 'previousEnd'),
        },
        c,
        ['page']
      )
      return { ...current, previous: previous.rows, previousMayHaveMore: previous.mayHaveMore }
    },
    async properties(_, c) {
      return request(gsc, await token(c, 'googleOAuth2'))
    },
    async inspect(a, c) {
      return request(
        'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
        await token(c, 'googleOAuth2'),
        { siteUrl: required(a.site, 'site'), inspectionUrl: required(a.url, 'url') }
      )
    },
  },
  [{
    ...field('site', 'Search Console property', 'Choose a property', true),
    type: 'autocomplete', typeOptions: { loadOptionsMethod: 'sites', loadOptionsDependsOn: ['authentication'] },
    displayOptions: { show: { operation: ['pages', 'queries', 'performance', 'compare', 'inspect'] } },
  }, ...dateFields],
  'googleOAuth2',
  '{"limit":500,"offset":0}'
)

async function report(a: Data, c: Context, dimensions: string[]) {
  const property = required(a.property, 'GA4 property ID')
  if (!/^\d+$/.test(property)) throw Error('Expected numeric property ID')
  const fields = (names: string[]) => names.map((name) => ({ name }))
  const data = await request(
    'https://analyticsdata.googleapis.com/v1beta/properties/' + property + ':runReport',
    await token(c, 'googleOAuth2'),
    {
      dimensions: fields(dimensions),
      metrics: fields(a.metrics || ['sessions', 'totalUsers', 'screenPageViews', 'keyEvents']),
      dateRanges: [dates(a)],
      limit: bounded(a.limit, 1000, 10000),
      offset: a.offset ?? 0,
      dimensionFilter: a.dimensionFilter,
    }
  )
  const names = [...(data.dimensionHeaders || []), ...(data.metricHeaders || [])].map((h) => h.name)
  return {
    property,
    metadata: data.metadata,
    rowCount: data.rowCount,
    rows: (data.rows || []).map((r: Data) =>
      Object.fromEntries(
        [...(r.dimensionValues || []), ...(r.metricValues || [])].map((v, i) => [names[i], v.value])
      )
    ),
  }
}
export const Analytics = define(
  'google-analytics-4',
  'Google Analytics 4',
  'Read visits, acquisition, landing pages and conversion reports.',
  {
    traffic: (a, c) => report(a, c, ['date']),
    pages: (a, c) => report(a, c, ['landingPage']),
    acquisition: (a, c) => report(a, c, ['sessionSourceMedium']),
    report: (a, c) => report(a, c, a.dimensions || []),
    async compare(a, c) {
      const current = await report(a, c, a.dimensions || [])
      const previous = await report(
        {
          ...a,
          startDate: required(a.previousStart, 'previousStart'),
          endDate: required(a.previousEnd, 'previousEnd'),
        },
        c,
        a.dimensions || []
      )
      return { current, previous }
    },
  },
  [{
    ...field('property', 'Analytics property', 'Choose a property', true),
    type: 'autocomplete', typeOptions: { loadOptionsMethod: 'properties', loadOptionsDependsOn: ['authentication'] },
  }, ...dateFields],
  'googleOAuth2',
  '{"dimensions":["date"],"metrics":["sessions"]}'
)

SearchConsole.version = 2
SearchConsole.loadOptions = {
  async sites() {
    const { siteEntry } = await request(gsc, await token(this, 'googleOAuth2'))
    return (siteEntry || []).filter((s: Data) => s.siteUrl && s.permissionLevel !== 'siteUnverifiedUser')
      .map((s: Data) => ({ name: s.siteUrl, value: s.siteUrl }))
  },
}

Analytics.version = 2
Analytics.loadOptions = {
  async properties() {
    const access = await token(this, 'googleOAuth2')
    const options: { name: string; value: string }[] = []
    const query = new URLSearchParams({ pageSize: '200' })
    for (let page = 0; page < 50; page++) {
      const result = await request('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?' + query, access)
      for (const account of result.accountSummaries || []) {
        for (const summary of account.propertySummaries || []) {
          const id = /^properties\/(\d+)$/.exec(summary.property)?.[1]
          if (id) options.push({ name: [account.displayName, summary.displayName, id].filter(Boolean).join(' · '), value: id })
        }
      }
      if (!result.nextPageToken) return options
      query.set('pageToken', result.nextPageToken)
    }
    throw Error('Too many Analytics accounts to display.')
  },
}

export async function stripeList(a: Data, c: Context, resource: string, summary = false) {
  const secret = await token(c, 'apiKey')
  if (!/^rk_(test|live)_/.test(secret)) throw Error('Use a restricted Stripe read key')
  const params = new URLSearchParams({ limit: String(bounded(a.limit, 100, 100)), ...object(a.params) })
  if (a.cursor) params.set('starting_after', a.cursor)
  const rows: Data[] = [],
    totals: Record<string, number> = {}
  for (let page = 0; page < 20; page++) {
    const data = await request('https://api.stripe.com/v1/' + resource + '?' + params, secret)
    for (const r of data.data) {
      const { id, created, currency, amount, status, type, net, fee } = r
      rows.push({ id, created, currency, amount, status, type, net, fee })
      if (summary && ['charge', 'refund'].includes(type) && /^[a-z]{3}$/.test(currency))
        totals[currency] = (totals[currency] || 0) + amount
    }
    const cursor = data.data.at(-1)?.id
    if (!summary) return { rows, hasMore: data.has_more, cursor }
    if (!data.has_more) return { totalsMinorUnits: totals, transactions: rows.length }
    if (!cursor) break
    params.set('starting_after', cursor)
  }
  throw Error('Narrow the Stripe date range to avoid incomplete totals')
}
export const Stripe = define(
  'stripe-reports',
  'Stripe',
  'Read payments, subscriptions, refunds and balance transactions with a restricted read key.',
  {
    payments: (a, c) => stripeList(a, c, 'payment_intents'),
    subscriptions: (a, c) => stripeList(a, c, 'subscriptions'),
    refunds: (a, c) => stripeList(a, c, 'refunds'),
    balance: (a, c) => stripeList(a, c, 'balance_transactions'),
    revenue: (a, c) => stripeList(a, c, 'balance_transactions', true),
    async compare(a, c) {
      return {
        current: await stripeList(a, c, 'balance_transactions', true),
        previous: await stripeList(
          { ...a, params: object(a.previousParams) },
          c,
          'balance_transactions',
          true
        ),
      }
    },
  },
  [],
  'apiKey',
  '{"params":{"created[gte]":1704067200}}'
)
