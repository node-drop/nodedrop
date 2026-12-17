import type { Template } from './sampleTemplates'

type Step = [type: string, name: string, parameters: Record<string, unknown>]
const sample = (data: unknown): Step => [
  'json',
  'Sample input',
  { mode: 'json', jsonData: JSON.stringify(data, null, 2) },
]
const review = (title: string): Step => ['human-approval', title, { operation: 'review', title }]
const save = (table: string, key: string): Step => [
  'data-tables',
  'Save result',
  { operation: 'upsert', table, key },
]
const model = (systemPrompt: string, userMessage: string): Step => [
  'openai',
  'Prepare draft',
  { task: 'chat', systemPrompt, userMessage, model: 'gpt-4o-mini', temperature: 0.3, maxTokens: 800 },
]
const discover: Step = [
  'content-discovery',
  'Find relevant topics',
  { operation: 'discover', audience: 'language learning exams', options: '{"minScore":20}' },
]
const report = sample({
  rows: [
    { page: 'https://example.com/practice', clicks: 6, impressions: 800, position: 6 },
    { page: 'https://example.com/guide', clicks: 90, impressions: 1000, position: 2 },
  ],
})
const release = sample({
  url: 'https://example.com/news',
  title: 'New language practice exams',
  text: 'Learners can now review missed questions after their language exams.',
})
const inspect: Step = ['repository', 'Pin source revision', { operation: 'inspect', profile: 'website' }]
const check: Step = ['build-test', 'Test a clean snapshot', { operation: 'test', profile: 'website' }]
const screen: Step = [
  'browser-automation',
  'Inspect rendered page',
  { operation: 'inspect', profile: 'website' },
]
const rank: Step = ['seo-analysis', 'Prioritize pages', { operation: 'rank' }]

function template(
  id: string,
  name: string,
  description: string,
  setup: string,
  steps: Step[],
  featured = false
): Template {
  const chain: Step[] = [
    ['manual-trigger', 'Run manually', {}],
    ...steps,
    ['data-preview', 'Preview result', { previewSource: 'all', displayMode: 'json' }],
  ]
  const nodes = chain.map(([type, name, parameters], i) => ({
    id: id + '-' + i,
    type,
    name,
    parameters,
    position: { x: 240 * i, y: 160 },
  }))
  const connections = nodes
    .slice(1)
    .map((node, i) => ({
      id: id + '-edge-' + i,
      sourceNodeId: nodes[i].id,
      targetNodeId: node.id,
      sourceOutput: 'main',
      targetInput: 'main',
    }))
  const date = new Date('2026-12-17T00:00:00Z')
  return {
    id,
    name,
    description,
    longDescription:
      description +
      ' ' +
      setup +
      ' Save the workflow before running it. Review requests appear under Automations.',
    category: 'Automation',
    tags: [...new Set(steps.map(([type]) => type))],
    nodeCount: nodes.length,
    downloads: 0,
    rating: 0,
    author: 'NodeDrop',
    featured,
    createdAt: date,
    updatedAt: date,
    workflow: { name, title: name, description, nodes, connections, category: 'Automation', settings: {} },
  }
}
export const automationTemplates = [
  template(
    'seo-review',
    'SEO opportunity review',
    'Find low click-through rates and save an approved report.',
    'Includes sample search metrics. Replace Sample input with Search Console → Pages for your site.',
    [report, rank, review('Review SEO opportunities'), save('SEO reports', 'latest')],
    true
  ),
  template(
    'release-checks',
    'Release checks',
    'Inspect a revision and test it before a release review.',
    'Requires the website runner profile with repository.inspect and build-test.test. No deployment is triggered.',
    [inspect, check, review('Review test results')]
  ),
  template(
    'business-report',
    'Daily business review',
    'Compare visits and revenue for the day using a synthetic briefing.',
    'Connect OpenAI. Replace the sample with your reporting data. Use a schedule trigger for daily runs.',
    [
      sample({
        summary: 'Today 423 sessions, 13 sales, EUR 340. Yesterday 390 sessions, 11 sales, EUR 314.',
      }),
      model(
        'Compare equivalent periods, keep currencies separate and identify missing evidence.',
        '{{json.summary}}'
      ),
      review('Check daily report'),
      save('Briefings', 'latest'),
    ]
  ),
  template(
    'editorial-plan',
    'Content planning',
    'Extract and rank topics from public product information.',
    'Runs with sample content and requires no provider credentials. Replace the sample with rendered page text or published releases.',
    [release, discover],
    true
  ),
  template(
    'site-health',
    'Website health review',
    'Check a rendered page for missing metadata and indexing issues.',
    'Set the authorized URL in the website runner profile. Requires browser-automation.inspect.',
    [screen, ['seo-analysis', 'Inspect metadata', { operation: 'audit' }], review('Review website issues')]
  ),
  template(
    'support-review',
    'Support and feature review',
    'Prepare a draft reply and flag possible product improvements.',
    'Connect OpenAI. Replace sample data with a ticket source and remove private information first. This workflow does not email customers.',
    [
      sample({ ticket: 'Can I review my mistakes after an exam?' }),
      model(
        'Draft a reply in the customer language and list any feature request separately. Do not invent capabilities.',
        '{{json.ticket}}'
      ),
      review('Review support reply'),
      save('Support', 'latest'),
    ]
  ),
  template(
    'social-preview',
    'Social post review',
    'Check a single destination and review a planned post.',
    'Connect GetSocialMCP and replace the example account and text. This template ends after review. To publish, insert GetSocialMCP → Submit immediately after approval.',
    [
      [
        'getsocialmcp',
        'Check destination',
        {
          operation: 'preview',
          options: JSON.stringify({ account_ids: ['replace-me'], text: 'Try our latest practice exam.' }),
        },
      ],
      review('Review post and destination'),
    ]
  ),
  template(
    'campaign-progress',
    'Campaign progress',
    'Count each confirmed publication receipt once.',
    'Create a goal named Campaign in Automations. The example uses a synthetic receipt. Replace it with a confirmed publication ID.',
    [
      sample({ id: 'demo-receipt' }),
      [
        'data-tables',
        'Count confirmed event',
        { operation: 'progress', table: 'Campaign', key: '{{json.id}}' },
      ],
    ]
  ),
  template(
    'tested-change',
    'Test a proposed fix',
    'Create a single-file patch and test it on a disposable snapshot.',
    'Configure the website runner. Replace the path and exact original text in the coding node. This template leaves the repository unchanged.',
    [
      inspect,
      [
        'ai-coding-agent',
        'Prepare exact edit',
        {
          profile: 'website',
          operation: 'replace',
          options: JSON.stringify({ path: 'test.js', before: 'old', after: 'new' }),
        },
      ],
      check,
      review('Review tested patch'),
    ]
  ),
]
