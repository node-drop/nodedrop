export * from "./manifest"
/** Public contract for JavaScript and TypeScript node authors. */
export type Item = { json: Record<string, unknown> }
export type Input = { main?: Item[][] }
export type Output = Record<string, Item[]>[]
export interface Context {
  getNodeParameter(name: string, itemIndex?: number): unknown
  getCredentials(type: string): Promise<Record<string, unknown>>
  resolveValue(value: unknown, item: Item["json"]): unknown
  logger: { info(message: string): void; warn(message: string): void; error(message: string): void }
}
export interface NodeDefinition {
  name: string
  displayName: string
  description: string
  group: string[]
  version: number
  inputs: string[]
  outputs: string[]
  properties: { name: string; displayName: string; type: string; [key: string]: unknown }[]
  execute(this: Context, data: Input): Promise<Output>
}
export function defineNode<T extends NodeDefinition>(node: T): T { return node }

export function parameter<T>(ctx: Pick<Context, "getNodeParameter">, key: string, fallback: T, index = 0): T {
  const [name, ...parts] = key.split(".")
  let value = ctx.getNodeParameter(name, index)
  for (const part of parts) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, part)) return fallback
    value = (value as Record<string, unknown>)[part]
  }
  return (value ?? fallback) as T
}

export const items = (input: Input) => input.main?.[0] ?? []
export const output = (rows: Item["json"][]): Output => [{ main: rows.map(json => ({ json })) }]
export async function credentials(ctx: Pick<Context, "getCredentials">, type: string) {
  const value = await ctx.getCredentials(type)
  if (!value) throw new Error("Missing credentials for " + type)
  return value
}
export function resolve(ctx: Context, value: unknown, item: Item) {
  return ctx.resolveValue(value, item.json)
}

interface Failure {
  code?: string
  status?: number
  response?: { status?: number; headers?: Record<string, string>; data?: { error?: { code?: number } } }
}
export function isTransient(error: Failure, method = "GET"): boolean {
  const status = error?.response?.status ?? error?.status
  const headers = error?.response?.headers
  if (status === 429 || (status === 403 && headers?.["x-ratelimit-remaining"] === "0")
    || error?.response?.data?.error?.code === 80007) return true
  // A transport failure may mean a write has already reached its destination.
  if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return false
  if (status !== undefined) return status === 408 || (status >= 500 && status <= 599)
  return ["ECONNRESET", "ECONNABORTED", "ETIMEDOUT", "EAI_AGAIN"].includes(error?.code ?? "")
}

export interface RetryOptions {
  method?: string
  maxRetries?: number
  retryDelay?: number
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
}
export async function retry<T>(request: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { maxRetries = 3, retryDelay = 1000, signal } = options
  const limit = Number.isFinite(maxRetries) ? Math.min(5, Math.max(0, Math.floor(maxRetries))) : 0
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    try { return await request() } catch (error) {
      const failure = error as Failure
      if (attempt >= limit || !isTransient(failure, options.method)) throw error
      const headers = failure.response?.headers
      const after = headers?.["retry-after"]
      const reset = Number(headers?.["x-ratelimit-reset"]) * 1000 - Date.now()
      const delay = after ? (Number.isFinite(+after) ? +after * 1000 : Date.parse(after) - Date.now()) : reset
      const wait = Math.max(0, retryDelay * 2 ** attempt, delay || 0)
      if (!Number.isFinite(wait) || wait > 30000) throw error
      if (options.sleep) await options.sleep(wait)
      else await new Promise<void>((done, fail) => {
        const cancel = () => { clearTimeout(timer); fail(signal?.reason) }
        const timer = setTimeout(() => { signal?.removeEventListener("abort", cancel); done() }, wait)
        signal?.addEventListener("abort", cancel, { once: true })
      })
    }
  }
}

export async function request(url: string, init: RequestInit & RetryOptions & { timeout?: number } = {}) {
  const { timeout = 30000, maxRetries, retryDelay, sleep, signal, ...params } = init
  return retry(async () => {
    const deadline = AbortSignal.timeout(timeout)
    const response = await fetch(url, { ...params, signal: signal ? AbortSignal.any([signal, deadline]) : deadline })
    if (!response.ok) {
      await response.body?.cancel()
      throw Object.assign(new Error("HTTP " + response.status), {
        response: { status: response.status, headers: Object.fromEntries(response.headers.entries()) }
      })
    }
    return response
  }, { method: params.method, maxRetries, retryDelay, sleep, signal })
}
