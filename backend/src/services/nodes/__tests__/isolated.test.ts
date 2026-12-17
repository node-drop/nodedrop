import { expect, test } from 'bun:test'
import { runTransform, transformPackage } from '../IsolatedTransform'

test('guest gets JSON only and no host bindings', async () => {
  const rows = await runTransform('return items.map(x => ({ value: x.n * 2, bindings: [typeof fetch, typeof process, typeof require, typeof Bun] }))', [{ n: 2 }])
  expect(rows).toEqual([{ value: 4, bindings: Array(4).fill('undefined') }])
})
test('malformed output and loops are stopped; next run works', async () => {
  await expect(runTransform('return 42', [])).rejects.toThrow('array')
  await expect(runTransform('for(;;){}', [])).rejects.toThrow()
  await expect(runTransform('return [{x: "a".repeat(1100000)}]', [])).rejects.toThrow()
  expect(await runTransform('return items', [])).toEqual([])
}, 18000)
test('cancellation and payload limits', async () => {
  const control = new AbortController()
  const run = runTransform('for(;;){}', [], control.signal)
  control.abort()
  await expect(run).rejects.toThrow('cancelled')
  await expect(runTransform('return items', ['x'.repeat(1100000)])).rejects.toThrow('too large')
  expect(transformPackage.safeParse({ name: 'github', source: 'return items' }).success).toBe(false)
})

test('workflow cancellation interrupts a running guest', async () => {
  await expect(runTransform('for(;;){}', [], undefined, async () => true)).rejects.toThrow('cancelled')
  expect(await runTransform('return items', [])).toEqual([])
})
