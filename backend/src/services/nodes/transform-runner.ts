// Runs in a disposable process. The guest has no host bindings, module loader or I/O.
import { getQuickJS } from 'quickjs-emscripten'
import { readFileSync } from 'node:fs'

async function run() {
  const { source, items } = JSON.parse(readFileSync(0, 'utf8'))
  const engine = await getQuickJS()
  const runtime = engine.newRuntime()
  runtime.setMemoryLimit(16 * 1024 * 1024)
  runtime.setMaxStackSize(256 * 1024)
  const deadline = performance.now() + 400
  runtime.setInterruptHandler(() => performance.now() >= deadline)
  const context = runtime.newContext()
  try {
    const input = JSON.stringify(JSON.stringify(items))
    const result = context.evalCode(
      '"use strict"; JSON.stringify((function transform(items) {\n' + source + '\n})(JSON.parse(' + input + ')))',
      'transform.js', { type: 'global' }
    )
    if (result.error) {
      result.error.dispose()
      throw Error('Transform failed')
    }
    try {
      if (context.typeof(result.value) !== 'string') throw Error('Missing output')
      const json = context.getString(result.value)
      if (Buffer.byteLength(json) > 1024 * 1024) throw Error('Output too large')
      process.stdout.write(json)
    } finally { result.value.dispose() }
  } finally { context.dispose(); runtime.dispose() }
}

run().catch(() => { process.exitCode = 1 })
