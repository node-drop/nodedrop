import type { NodeDefinition, NodeExecutionContext, NodeProperty } from '../../types/node.types'
import { fieldsFor, icons } from './fields'

export type Data = Record<string, any>
export type Context = NodeExecutionContext
type Action = (args: Data, ctx: Context, items: Data[]) => Promise<Data> | Data
export const field = (name: string, displayName: string, example = '', required = false): NodeProperty => ({
  name,
  displayName,
  type: 'string',
  default: '',
  placeholder: example,
  required,
})
export function required(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw Error('Provide ' + label)
  return value.trim()
}
export function object(value: unknown): Data {
  if (!value) return {}
  const parsed = typeof value === 'string' ? JSON.parse(value) : value
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Expected a JSON object')
  return parsed as Data
}
export function bounded(value: unknown, fallback: number, max: number) {
  const n = Number(value ?? fallback)
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw Error('Expected integer between 1 and ' + max)
  return n
}
export function define(
  name: string,
  displayName: string,
  description: string,
  actions: Record<string, Action>,
  fields: NodeProperty[] = [],
  credential?: string,
  example = '{}',
  batch = false
): NodeDefinition {
  fields = [...fields, ...fieldsFor(name)]
  const options = Object.keys(actions).map((value) => ({
    value,
    name: value.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
  }))
  return {
    name,
    displayName,
    description,
    group: ['transform'],
    version: 1,
    icon: 'lucide:' + icons[name],
    color: '#157b62',
    inputs: ['main'],
    outputs: ['main'],
    defaults: { operation: options[0].value, options: '{}' },
    ...(credential
      ? { credentials: [{ name: credential, displayName: 'Authentication', properties: [] }] }
      : {}),
    properties: [
      {
        name: 'operation',
        displayName: 'Operation',
        type: 'options',
        default: options[0].value,
        options,
        required: true,
      },
      ...(credential
        ? [
            {
              name: 'authentication',
              displayName: 'Authentication',
              type: 'credential' as const,
              allowedTypes: [credential],
              default: '',
              required: true,
            },
          ]
        : []),
      ...fields,
      {
        name: 'options',
        displayName: 'Options',
        type: 'json',
        default: '{}',
        description:
          'Additional operation settings. Use expressions to map incoming data. Example: ' + example,
        placeholder: example,
      },
    ],
    async execute(input) {
      const items = this.extractJsonData(this.normalizeInputItems(input.main || []))
      const op = this.getNodeParameter('operation') || options[0].value
      if (!Object.hasOwn(actions, op)) throw Error('Unknown operation')
      const main = []
      for (let i = 0; i < (batch ? 1 : Math.max(1, items.length)); i++) {
        const args = { ...object(this.getNodeParameter('options', i)) }
        for (const f of fields) {
          const show = f.displayOptions?.show?.operation
          if (Array.isArray(show) && !show.includes(op)) continue
          const value = this.getNodeParameter(f.name, i)
          if (value !== undefined && value !== '') args[f.name] = value
        }
        if (name === 'getsocialmcp' && op === 'preview' && args.account) {
          args.account_ids = [args.account]
          delete args.account
        }
        main.push({ json: await actions[op](args, this, batch ? items : items.slice(i, i + 1)) })
      }
      return [{ main }]
    },
  }
}
export async function token(ctx: Context, type: string) {
  const c = await ctx.getCredentials(type)
  return required(c?.accessToken || c?.token || c?.apiKey || c?.access_token, type + ' credential')
}
export async function request(
  url: string,
  secret: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  headers: Record<string, string> = {},
  onResponse?: (res: Response) => void
) {
  const res = await fetch(url, {
    method,
    signal: AbortSignal.timeout(25000),
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw Error(new URL(url).hostname + ' returned ' + res.status)
  onResponse?.(res)
  if (res.status === 204 || (res.status === 202 && res.headers.get('content-length') === '0'))
    return { accepted: true }
  const reader = res.body?.getReader()
  if (!reader) throw Error('Empty provider response')
  const parts: Uint8Array[] = []
  let size = 0
  while (true) {
    const part = await reader.read()
    if (part.done) break
    if ((size += part.value.length) > 8_000_000) {
      await reader.cancel()
      throw Error('Provider response too large. Reduce the page size.')
    }
    parts.push(part.value)
  }
  const raw = Buffer.concat(parts).toString()
  if (res.headers.get('content-type')?.includes('text/event-stream')) {
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        const event = JSON.parse(line.slice(5))
        if (event.id !== undefined) return event
      }
    }
    throw Error('Missing tool result')
  }
  return JSON.parse(raw)
}
