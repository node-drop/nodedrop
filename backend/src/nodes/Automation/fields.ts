import type { NodeProperty } from '../../types/node.types'

// Keep the editor contract beside each operation family. JSON options still support advanced provider arguments.
type Entry = [string, string, string, string]
const settings: Record<string, Entry[]> = {
  'google-search-console': [
    ['url', 'URL to inspect', 'https://example.com/guide', 'inspect'],
    ['previousStart', 'Previous start', 'YYYY-MM-DD', 'compare'],
    ['previousEnd', 'Previous end', 'YYYY-MM-DD', 'compare'],
  ],
  'google-analytics-4': [
    ['previousStart', 'Previous start', 'YYYY-MM-DD', 'compare'],
    ['previousEnd', 'Previous end', 'YYYY-MM-DD', 'compare'],
  ],
  'stripe-reports': [
    ['cursor', 'Start after transaction', 'Provider record ID', 'balance payments subscriptions refunds'],
  ],
  'data-tables': [['field', 'Numeric field', 'amount', 'summarize']],
  'seo-analysis': [
    ['minCtr', 'Minimum CTR (%)', '2', 'rank compare'],
    ['minImpressions', 'Minimum impressions', '100', 'rank compare'],
  ],
  repository: [
    ['path', 'File path', 'src/page.tsx', 'read'],
    ['query', 'Find text', 'Page title', 'search'],
    ['base', 'Compare with commit', 'Full SHA', 'diff'],
  ],
  'ai-coding-agent': [
    ['path', 'File path', 'src/page.tsx', 'replace propose review'],
    ['before', 'Unique original text', 'Existing title', 'replace'],
    ['after', 'Replacement', 'New title', 'replace'],
    ['task', 'Task', 'Describe the change or review', 'propose review'],
  ],
  'browser-automation': [
    ['expected', 'Expected text', 'Welcome', 'verify'],
    ['title', 'Expected page title', 'Page title', 'verify'],
    ['description', 'Expected meta description', 'Page summary', 'verify'],
    ['baseline', 'Screenshot SHA-256', 'Previous screenshot hash', 'compare'],
  ],
  deployment: [
    ['owner', 'GitHub owner', 'Organization', 'githubActions prepareDispatch'],
    ['repo', 'Repository', 'Project', 'githubActions prepareDispatch'],
    ['account', 'Cloudflare account ID', 'Account ID', 'cloudflarePages cloudflareWorkers'],
    ['branch', 'Production branch', 'main', 'cloudflarePages cloudflareWorkers githubActions'],
    ['ref', 'Workflow ref', 'main', 'prepareDispatch'],
  ],
  getsocialmcp: [
    ['post_id', 'Post ID', '{{json.id}}', 'status'],
    ['account', 'Destination account', 'One provider account ID', 'preview'],
    ['text', 'Post text', 'Draft to check', 'preview'],
    ['scheduled_at', 'Schedule time', 'ISO timestamp with time zone', 'preview'],
    ['base64', 'Image in base64', '{{json.base64}}', 'uploadImage'],
    ['alt', 'Alternative text', 'Describe the image', 'uploadImage'],
  ],
  'human-approval': [['hours', 'Expires after (hours)', '24', 'review']],
  'content-discovery': [['minScore', 'Minimum relevance (%)', '20', 'discover']],
}
export function fieldsFor(type: string): NodeProperty[] {
  return (settings[type] || []).map(([name, displayName, placeholder, operations]) => ({
    name,
    displayName,
    placeholder,
    type: 'string',
    default: '',
    displayOptions: { show: { operation: operations.split(' ') } },
  }))
}
export const icons: Record<string, string> = {
  'seo-analysis': 'chart-no-axes-combined',
  'content-discovery': 'newspaper',
  repository: 'git-branch',
  'ai-coding-agent': 'code-xml',
  'build-test': 'flask-conical',
  'browser-automation': 'globe',
  deployment: 'rocket',
  'human-approval': 'user-check',
  'data-tables': 'table',
  'google-analytics-4': 'chart-column',
  'google-search-console': 'search',
  'stripe-reports': 'credit-card',
  getsocialmcp: 'share-2',
}
