import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import type { NodeDefinition } from '../../types/node.types'

export const transformPackage = z.object({
  format: z.literal('nodedrop-transform-v1'),
  name: z.string().regex(/^community-[a-z][a-z0-9-]{1,60}$/),
  version: z.string().regex(/^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/),
  displayName: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  source: z.string().trim().min(1).max(32768)
}).strict()
export type TransformPackage = z.infer<typeof transformPackage>
const limit = 1024 * 1024
let active = 0

export async function runTransform(source: string, items: unknown[], signal?: AbortSignal,
  isCancelled?: () => boolean | Promise<boolean>): Promise<Record<string, unknown>[]> {
  signal?.throwIfAborted()
  const request = JSON.stringify({ source, items })
  if (source.length > 32768 || Buffer.byteLength(request) > limit) throw Error('Transform input too large')
  if (active >= 4) throw Error('Transform runner is busy')
  active++
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--no-env-file', path.join(__dirname, 'transform-runner.ts')], {
        cwd: tmpdir(), windowsHide: true, env: {}, stdio: ['pipe', 'pipe', 'ignore']
      })
      let failure: Error | undefined
      let length = 0
      const chunks: Buffer[] = []
      const stop = (message: string) => {
        failure ??= Error(message)
        child.kill('SIGKILL')
      }
      const abort = () => stop('Transform cancelled')
      signal?.addEventListener('abort', abort, { once: true })
      // Only queued and realtime transforms need to follow workflow cancellation.
      let checking = false
      let closed = false
      const monitor = isCancelled && setInterval(async () => {
        if (checking) return
        checking = true
        try {
          if (await isCancelled() && !closed) abort()
        } catch {
          if (!closed) stop('Transform cancellation check failed')
        } finally { checking = false }
      }, 100)
      const timer = setTimeout(() => stop('Transform timed out'), 4000)
      child.on('error', () => { failure = Error('Transform runner unavailable') })
      child.stdin.on('error', () => stop('Transform input failed'))
      child.stdout.on('data', (data: Buffer) => {
        length += data.length
        if (length > limit) stop('Transform output too large')
        else chunks.push(data)
      })
      child.on('close', code => {
        closed = true
        clearInterval(monitor)
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        if (failure || code !== 0) return reject(failure ?? Error('Transform failed or exceeded its limits'))
        try {
          const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (!Array.isArray(result) || result.length > 10000 ||
            result.some(row => row === null || typeof row !== 'object' || Array.isArray(row))) throw Error()
          resolve(result)
        } catch { reject(Error('Transform must return an array of JSON objects')) }
      })
      child.stdin.end(request)
    })
  } finally { active-- }
}

export function asNode(pkg: TransformPackage): NodeDefinition {
  return {
    name: pkg.name, displayName: pkg.displayName, description: pkg.description, version: 1,
    inputs: ['main'], outputs: ['main'], group: ['transform'], defaults: {}, properties: [],
    async execute(input) {
      const rows = (input.main?.[0] ?? []).map(item => item.json ?? item)
      const result = await runTransform(pkg.source, rows, this.signal, this.isCancelled)
      return [{ main: result.map(json => ({ json })) }]
    }
  }
}
