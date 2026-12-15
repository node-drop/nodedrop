import { describe, expect, test } from 'bun:test'
import path from 'node:path'
import { exportOf, officialRoot } from '../OfficialCatalog'

const input = { main: [[{ json: { title: 'Alpha' } }, { json: { title: 'Beta' } }]] }

function provider(file: string, params: Record<string, unknown>, key = 'x'.repeat(32)) {
  const definition = exportOf(path.join(officialRoot, file))
  return Object.assign(Object.create(definition), {
    getNodeParameter(name: string, index = 0) {
      expect(index).toBe(0)
      return params[name]
    },
    async getCredentials() {
      return { secret: key, accessToken: 'fixture', clientId: 'fixture', clientSecret: 'fixture' }
    },
    logger: { info() {}, warn() {}, error() {} },
  })
}

describe('provider contracts without external requests', () => {
  test('GitHub resolves each input and preserves absent optional fields', async () => {
    const node = provider('github/nodes/github.node.js', {
      operation: 'createIssue', owner: 'fixture', repo: 'example', title: '{{json.title}}',
    })
    const sent: unknown[] = []
    node.makeGitHubRequest = async (url: string, payload: object, _: unknown, method: string,
        timeout: number, retries: number, delay: number) => {
      expect(url).toBe('https://api.github.com/repos/fixture/example/issues')
      expect([method, timeout, retries, delay]).toEqual(['POST', 30000, 3, 1000])
      sent.push(payload)
      return { ...payload, number: sent.length }
    }
    const [result] = await node.execute(input)
    expect(sent).toEqual([{ title: 'Alpha' }, { title: 'Beta' }])
    expect(result.main[1].json.issueNumber).toBe(2)
  })

  test('Slack defaults and explicit zero retries work with missing options', async () => {
    for (const options of [undefined, { maxRetries: 0 }]) {
      const node = provider('slack/nodes/Slack.node.js', { operation: 'sendMessage', options })
      const calls: number[][] = []
      node.sendMessage = async (_item: unknown, _token: string, ...args: number[]) => {
        calls.push(args)
        return { success: true }
      }
      await node.execute(input)
      expect(calls).toEqual(Array(2).fill([30000, options?.maxRetries ?? 3, 1000]))
    }
  })

  test('Google Sheets creates the OAuth client and applies read defaults', async () => {
    const node = provider('google-sheets/nodes/GoogleSheets.node.js', { operation: 'read' })
    const calls: number[][] = []
    node.readSheet = async (_item: unknown, client: { spreadsheets: object }, ...args: number[]) => {
      expect(client.spreadsheets).toBeDefined()
      calls.push(args)
      return { success: true }
    }
    await node.execute(input)
    expect(calls).toEqual([[3, 1000], [3, 1000]])
  })

  test('JWT sign and verify preserve claims and reject the wrong or weak key', async () => {
    const file = 'jwt-auth/nodes/JwtAuth.node.js'
    const [signed] = await provider(file, { operation: 'sign' }).execute(input)
    const tokens = { main: [signed.main] }
    const [verified] = await provider(file, {}).execute(tokens)
    expect(verified.main[1].json.claims.title).toBe('Beta')
    await expect(provider(file, {}, 'y'.repeat(32)).execute(tokens)).rejects.toThrow('invalid signature')
    await expect(provider(file, {}, 'short').execute(tokens)).rejects.toThrow('32 bytes')
  })
})

describe('internal integration', () => {
  const file = 'nodedrop/nodes/nodedrop.node.js'
  test('refuses workspace changes before accessing host services', async () => {
    const node = provider(file, { workspace: 'other' })
    node.workspaceId = 'current'
    await expect(node.execute(input)).rejects.toThrow('workflow workspace')
  })
  test('returns credential metadata only', async () => {
    const node = provider(file, {})
    const fake = { listCredentials: () => [{ id: 'item', type: 'test', name: 'Test', data: { private: true } }] }
    const rows = await node.handleCredentials(fake, 'list', input, 'user', 'current')
    expect(rows[0].name).toBe('Test')
    expect(rows[0]).not.toHaveProperty('data')
  })
})
