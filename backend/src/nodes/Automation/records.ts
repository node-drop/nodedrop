import { define, field, object, required, bounded, type Context, type Data } from './common'
import { createHash } from 'node:crypto'

export async function query(sql: string, params: unknown[] = []) {
  const { pool } = await import('../../db/client')
  return (await pool.query(sql, params)).rows as Data[]
}
export function scope(ctx: Context) {
  return required(ctx.workspaceId, 'workspace context')
}
export function key(v: unknown) {
  const s = required(v, 'a record or profile name')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,119}$/.test(s)) throw Error('Use a short alphanumeric name')
  return s
}
export function json(data: unknown) {
  const s = JSON.stringify(data)
  if (Buffer.byteLength(s) > 256000) throw Error('Record exceeds 256 KB')
  return s
}
export function digest(data: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify(data, (_, v) =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]])
            )
          : v
      )
    )
    .digest('hex')
}
export async function read(w: string, c: string, k: string) {
  return (
    await query('select value from automation_records where workspace=$1 and collection=$2 and key=$3', [
      w,
      c,
      k,
    ])
  )[0]?.value
}
export async function put(w: string, c: string, k: string, data: Data, insert = false) {
  return (
    await query(
      'insert into automation_records as r(workspace,collection,key,value) values($1,$2,$3,$4) ' +
        (insert
          ? 'on conflict do nothing'
          : 'on conflict(workspace,collection,key) do update set value=excluded.value,updated_at=now()') +
        ' returning key,value',
      [w, c, k, json(data)]
    )
  )[0]
}
export async function permit(ctx: Context, kind: string, profile?: string) {
  const w = scope(ctx)
  const policy = (await read(w, 'policy', 'default')) || {}
  if (policy.stopped || policy.disabled?.includes(kind)) throw Error('Paused by workspace automation policy')
  if (profile && policy.profiles?.length && !policy.profiles.includes(profile))
    throw Error('Profile is outside workspace policy')
  const day = new Date().toISOString().slice(0, 10)
  const limit = bounded(policy.dailyLimit, 1000, 1000000)
  const used = await query(
    `insert into automation_records as r(workspace,collection,key,value) values($1,'usage',$2,'{"count":1}')
    on conflict(workspace,collection,key) do update set value=jsonb_build_object('count',(r.value->>'count')::int+1),updated_at=now()
    where (r.value->>'count')::int<$3 returning value`,
    [w, day, limit]
  )
  if (!used.length) throw Error('Daily automation limit reached')
}
export async function profileFor(ctx: Context, profile: string) {
  const p = await read(scope(ctx), 'agents', key(profile))
  if (!p || !p.enabled) throw Error('Unknown or disabled agent profile')
  await permit(ctx, 'agent', profile)
  const month = new Date().toISOString().slice(0, 7)
  const limit = bounded(p.monthlyLimit, 1000, 1000000)
  const usage = await query(
    `insert into automation_records as r(workspace,collection,key,value) values($1,'agent-usage',$2,'{"count":1}')
    on conflict(workspace,collection,key) do update set value=jsonb_build_object('count',(r.value->>'count')::int+1),updated_at=now()
    where (r.value->>'count')::int<$3 returning value`,
    [scope(ctx), month + ':' + profile, limit]
  )
  if (!usage.length) throw Error('Agent monthly request limit reached')
  return p
}
const collection = (a: Data) => 'table:' + key(a.table)
async function save(a: Data, ctx: Context, items: Data[], insert: boolean) {
  const result = await put(scope(ctx), collection(a), key(a.key), object(a.value ?? items[0]), insert)
  if (!result) throw Error('Record already exists')
  return result
}
export const DataTables = define(
  'data-tables',
  'Data Tables',
  'Store workspace records, query JSON fields and record goal progress. Tables are created on first write.',
  {
    upsert: (a, c, i) => save(a, c, i, false),
    insert: (a, c, i) => save(a, c, i, true),
    async get(a, c) {
      const value = await read(scope(c), collection(a), key(a.key))
      return { found: !!value, value: value ?? null }
    },
    async list(a, c) {
      return {
        rows: await query(
          'select key,value,updated_at from automation_records where workspace=$1 and collection=$2 and value @> $3::jsonb order by key limit $4 offset $5',
          [
            scope(c),
            collection(a),
            json(object(a.filter)),
            bounded(a.limit, 100, 1000),
            bounded(a.page, 1, 10000) * bounded(a.limit, 100, 1000) - bounded(a.limit, 100, 1000),
          ]
        ),
      }
    },
    async update(a, c) {
      const [row] = await query(
        'update automation_records set value=value || $4::jsonb,updated_at=now() where workspace=$1 and collection=$2 and key=$3 returning key,value',
        [scope(c), collection(a), key(a.key), json(object(a.value))]
      )
      if (!row) throw Error('Missing record')
      return row
    },
    async remove(a, c) {
      return {
        removed: !!(
          await query(
            'delete from automation_records where workspace=$1 and collection=$2 and key=$3 returning key',
            [scope(c), collection(a), key(a.key)]
          )
        )[0],
      }
    },
    async summarize(a, c) {
      return (
        await query(
          `select count(*)::int as count,coalesce(sum(case when jsonb_typeof(value->$3::text)='number' then (value->>$3::text)::numeric end),0) as total
    from automation_records where workspace=$1 and collection=$2 and value @> $4::jsonb`,
          [scope(c), collection(a), key(a.field), json(object(a.filter))]
        )
      )[0]
    },
    async progress(a, c) {
      const goal = key(a.table),
        receipt = required(a.key, 'confirmed event ID')
      const w = scope(c)
      const target = await read(w, 'goals', goal)
      if (!target) throw Error('Create the goal in Automations first')
      const added = await put(w, 'receipts:' + goal, receipt, { recordedAt: new Date().toISOString() }, true)
      const [{ count }] = await query(
        'select count(*)::int as count from automation_records where workspace=$1 and collection=$2',
        [w, 'receipts:' + goal]
      )
      return { goal, added: !!added, count, target: target.target, complete: count >= target.target }
    },
  },
  [field('table', 'Table or goal', 'Campaigns', true), field('key', 'Record or receipt ID', '{{json.id}}')],
  undefined,
  '{"filter":{"status":"ready"},"limit":100}'
)
