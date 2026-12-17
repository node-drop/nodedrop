import type { Credential } from '@/types'

export const googleApps = {
  analytics: 'Google Analytics 4',
  searchConsole: 'Google Search Console',
  sheets: 'Google Sheets',
  drive: 'Google Drive',
  gmail: 'Gmail',
  calendar: 'Google Calendar',
}
export type Service = keyof typeof googleApps
const nodeServices: Record<string, Service> = {
  'google-analytics-4': 'analytics', 'google-search-console': 'searchConsole',
  'google-sheets': 'sheets', 'google-sheets-trigger': 'sheets',
  'google-drive': 'drive', gmail: 'gmail', gmailTrigger: 'gmail', 'gmail-tool': 'gmail',
  'google-calendar': 'calendar',
}
export const serviceForNode = (node?: string) => node ? nodeServices[node] : undefined
export type GoogleAccount = { email: string; services: Service[] }
export const googleAccount = (credential: Credential) =>
  (credential as Credential & { googleAccount?: GoogleAccount }).googleAccount

export const apps = {
  airtable: {
    name: 'Airtable', origin: 'https://airtable.com', nodes: ['airtable', 'airtable-trigger'],
    description: 'Read base structure and read, create, update or delete records in bases you choose.',
  },
  github: {
    name: 'GitHub', origin: 'https://github.com', nodes: ['github', 'github-trigger'],
    description: 'Read and write public repositories, including code, issues and pull requests.',
  },
  slack: {
    name: 'Slack', origin: 'https://slack.com', nodes: ['slack-message', 'slack-tool', 'slack-trigger', 'slack'],
    description: 'Send messages as NodeDrop and look up public channels and workspace members.',
  },
  hubspot: {
    name: 'HubSpot', origin: 'https://app.hubspot.com', nodes: ['hubspot'],
    description: 'Read and manage CRM contacts, companies and deals.',
  },
}
export type AppId = keyof typeof apps
export const appIds = Object.keys(apps) as AppId[]
export function connectedApp(credential: Credential) {
  return credential.id.startsWith('aconn_') ? appIds.find(id => id === credential.type) : undefined
}
