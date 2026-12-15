import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = path.resolve(root, process.env.NODEDROP_NODE_SOURCE || '../custom-nodes/registry')
const destination = path.join(root, 'backend/official-nodes')
const check = process.argv.includes('--check')
const mirror = process.argv.includes('--local-mirror')
const digest = value => createHash('sha256').update(value).digest('hex')
const read = file => file.endsWith('.png') ? fs.readFileSync(file) : fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const files = {}
function visit(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!['.git', 'node_modules', 'dist', 'coverage'].includes(entry.name)) visit(file)
    } else if (entry.isFile() && /\.(js|svg|png)$|^package\.json$/.test(entry.name)) {
      const key = path.relative(source, file).split(path.sep).join('/')
      const value = read(file)
      files[key] = digest(value)
      for (const base of mirror ? [destination, path.join(root, 'backend/custom-nodes')] : [destination]) {
        const target = path.join(base, key)
        if (check) {
          if (digest(read(target)) !== files[key]) throw Error('Changed node file ' + key)
        } else {
          if (fs.existsSync(target) && digest(read(target)) === files[key]) continue
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, value)
        }
      }
    }
  }
}
visit(source)
const lock = path.join(destination, 'catalog.lock.json')
const sorted = Object.fromEntries(Object.keys(files).sort().map(key => [key, files[key]]))
const content = JSON.stringify(sorted, null, 2) + '\n'
if (check) {
  if (read(lock) !== content) throw Error('Node inventory changed')
} else fs.writeFileSync(lock, content)
console.log('Verified ' + Object.keys(files).length + ' official files')
