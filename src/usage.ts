import { execFile } from "node:child_process"
import { stat } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"

export interface Call {
  id: string
  session: string
  project: string
  directory: string
  provider: string
  model: string
  time: number
  start: number
  compaction: boolean
  input: number
  output: number
  read: number
  write: number
  cost: number
}

export interface Log {
  id: string
  model: string
  time: number
  input: number
  output: number
  read: number
  write: number
  cny: number
}

export type Ledger = Readonly<Record<string, { readonly id: string; readonly cny: number }>>

const sql = promisify(execFile)
const v2 = `
  SELECT 'v2:' || m.id AS id, s.id AS session, s.project_id AS project, s.directory,
         m.data AS result, m.data AS model, m.time_updated AS recorded,
         m.time_created AS started, m.type = 'compaction' AS compaction
  FROM session_message m JOIN session_v2 s ON s.id = m.session_id
  WHERE m.type IN ('assistant', 'compaction')
    AND json_valid(m.data) AND json_type(m.data, '$.tokens') = 'object'
    AND ((m.type = 'assistant' AND json_type(m.data, '$.time.completed') IN ('integer', 'real'))
      OR (m.type = 'compaction' AND COALESCE(json_extract(m.data, '$.status'), 'completed') = 'completed'))`

function v1(hasV2: boolean) {
  // V1's message cost already includes its steps. Use the message only for imports without steps.
  const migrated = hasV2 ? "AND NOT EXISTS (SELECT 1 FROM session_v2 newer WHERE newer.id = s.id)" : ""
  return `
  SELECT 'v1:' || p.id AS id, s.id AS session, s.project_id AS project, s.directory,
         p.data AS result, m.data AS model, p.time_created AS recorded, p.time_created AS started, 0 AS compaction
  FROM part p JOIN message m ON m.id = p.message_id JOIN session s ON s.id = m.session_id
  WHERE json_valid(p.data) AND json_valid(m.data) AND json_extract(p.data, '$.type') = 'step-finish'
    ${migrated}
  UNION ALL
  SELECT 'v1msg:' || m.id, s.id, s.project_id, s.directory, m.data, m.data, m.time_updated, m.time_created, 0
  FROM message m JOIN session s ON s.id = m.session_id
  WHERE json_valid(m.data) AND json_extract(m.data, '$.role') = 'assistant'
    AND json_type(m.data, '$.tokens') = 'object'
    AND json_type(m.data, '$.time.completed') IN ('integer', 'real')
    ${migrated}
    AND NOT EXISTS (
      SELECT 1 FROM part p WHERE p.message_id = m.id AND json_valid(p.data)
      AND json_extract(p.data, '$.type') = 'step-finish'
    )`
}

function callsQuery(source: string) {
  return `WITH recorded AS (${source})
SELECT id, session, project, directory,
       COALESCE(json_extract(model, '$.model.providerID'), json_extract(model, '$.providerID'), '') AS provider,
       COALESCE(json_extract(model, '$.model.id'), json_extract(model, '$.modelID'), '') AS model,
       COALESCE(json_extract(result, '$.time.completed'), recorded) AS time,
       COALESCE(json_extract(result, '$.time.created'), started) AS start, compaction,
       COALESCE(json_extract(result, '$.tokens.input'), 0) AS input,
       COALESCE(json_extract(result, '$.tokens.output'), 0) + COALESCE(json_extract(result, '$.tokens.reasoning'), 0) AS output,
       COALESCE(json_extract(result, '$.tokens.cache.read'), 0) AS read,
       COALESCE(json_extract(result, '$.tokens.cache.write'), 0) AS write,
       COALESCE(json_extract(result, '$.cost'), 0) AS cost
FROM recorded ORDER BY time DESC, id DESC`
}

async function query(database: string, source: string): Promise<Call[]> {
  const { stdout } = await sql("/usr/bin/sqlite3", [
    "-init", "/dev/null", "-batch", "-readonly", "-json", "-cmd", ".timeout 1500", database, callsQuery(source),
  ], { timeout: 6000, maxBuffer: 32 * 1024 * 1024 })
  const rows: Call[] = stdout.trim() ? JSON.parse(stdout) : []
  for (const row of rows) row.compaction = Boolean(row.compaction)
  return rows
}

async function readSchema(database: string) {
  try {
    return await query(database, v2 + " UNION ALL " + v1(true))
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? ""
    if (/no such table: (session_v2|session_message)\b/.test(stderr)) return query(database, v1(false))
    if (/no such table: (message|part|session)\b/.test(stderr)) return query(database, v2)
    throw error
  }
}

async function stamp(path: string) {
  try {
    const info = await stat(path, { bigint: true })
    return [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return ""
    throw error
  }
}

async function databaseState(file: string) {
  const [db, wal, journal] = await Promise.all([stamp(file), stamp(file + "-wal"), stamp(file + "-journal")])
  return { version: JSON.stringify([file, db, wal, journal]), closed: !!db && !wal && !journal }
}

let cache: { version: string; rows: Call[] } | undefined

export async function readCalls(database: string): Promise<Call[]> {
  const file = resolve(database)
  const before = await databaseState(file)
  if (cache?.version === before.version) return cache.rows
  let rows: Call[]
  try {
    rows = await readSchema(file)
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? ""
    if (!before.closed || !stderr.includes("unable to open database file")) throw error
    // A closed WAL database can lack its shared-memory file in a read-only directory.
    // Never ignore a live WAL, even if a writer opens one while we are checking.
    if ((await databaseState(file)).version !== before.version) throw error
    rows = await readSchema(pathToFileURL(file).href + "?immutable=1")
    if ((await databaseState(file)).version !== before.version) return readSchema(file)
  }
  if ((await databaseState(file)).version === before.version) cache = { version: before.version, rows }
  return rows
}

function signature(item: Pick<Call, "model" | "input" | "output" | "read" | "write">) {
  return JSON.stringify([item.model, item.input, item.output, item.read, item.write])
}

function uniqueLogs(logs: Log[]) {
  const entries = new Map<string, Log | null>()
  for (const log of logs) {
    if (!log.id || !log.model || !Number.isFinite(log.time) || !Number.isFinite(log.cny)) continue
    if (![log.input, log.output, log.read, log.write].every(n => Number.isSafeInteger(n) && n >= 0)) continue
    const first = entries.get(log.id)
    if (first === undefined) entries.set(log.id, log)
    else if (first && (first.cny !== log.cny || first.time !== log.time || signature(first) !== signature(log))) {
      entries.set(log.id, null)
    }
  }
  return entries.values()
}

// Old api.foo ids were list positions. Keep their charges, but never reserve a position as a durable bill id.
const legacyID = /^api\.foo:\d+$/

export function reconcile(calls: Call[], logs: Log[], previous: Ledger): Ledger {
  if (!logs.length || !calls.length) return previous
  const known = new Set(Object.values(previous).map(entry => entry.id).filter(id => !legacyID.test(id)))
  const available = new Map<string, Log[]>()
  for (const log of uniqueLogs(logs)) {
    if (!log || known.has(log.id)) continue
    const key = signature(log)
    const group = available.get(key) ?? []
    group.push(log)
    available.set(key, group)
  }
  if (!available.size) return previous

  const candidates = new Map<string, Log[]>()
  const claims = new Map<string, number>()
  for (const call of calls) {
    const prior = previous[call.id]
    if (prior && !legacyID.test(prior.id)) continue
    const matching = available.get(signature(call))
    if (!matching || candidates.has(call.id)) continue
    // A cached context summary may be saved several minutes after its generating request.
    const early = call.compaction && call.read + call.write > 0 ? 15 * 60_000 : 12_000
    const possible = matching.filter(log => log.time >= call.start - early && log.time <= call.time + 12_000)
    if (!possible.length) continue
    candidates.set(call.id, possible)
    for (const log of possible) claims.set(log.id, (claims.get(log.id) ?? 0) + 1)
  }

  const confirmed: Record<string, { id: string; cny: number }> = {}
  for (const [call, choices] of candidates) {
    if (choices.length !== 1 || claims.get(choices[0].id) !== 1) continue
    const [log] = choices
    const prior = previous[call]
    if (prior && (legacyID.test(log.id) || Math.abs(prior.cny - log.cny) > 1e-9)) continue
    confirmed[call] = { id: log.id, cny: log.cny }
  }

  return Object.keys(confirmed).length ? { ...previous, ...confirmed } : previous
}

export function groupCalls(calls: Call[], session: string, root: string, projectID?: string) {
  const id = projectID || calls.find(call => call.session === session)?.project
  const directory = root.replace(/\/+$/, "") || (root === "/" ? "/" : "")
  const sameProject: Call[] = []
  const sameSession: Call[] = []
  for (const call of calls) {
    if (call.session === session) {
      sameSession.push(call)
      sameProject.push(call)
      continue
    }
    if (id && id !== "global" && call.project === id) {
      sameProject.push(call)
      continue
    }
    // Distinct repositories can be nested. Scope unversioned, global sessions by directory.
    if (!directory || directory === "/" || (id && call.project !== "global")) continue
    if (call.directory === directory || (call.project === "global" && call.directory.startsWith(directory + "/"))) {
      sameProject.push(call)
    }
  }
  return { session: sameSession, project: sameProject }
}

export function summarize(calls: Call[], ledger: Ledger, apiFoo: ReadonlySet<string>) {
  const total = { cny: 0, usd: 0, ledgerCalls: 0, unknown: 0, calls: calls.length }
  for (const call of calls) {
    const charge = ledger[call.id]
    if (charge && Number.isFinite(charge.cny)) {
      total.cny += charge.cny
      total.ledgerCalls++
    } else if (Number.isFinite(call.cost) && call.cost > 0 && !apiFoo.has(call.provider)) {
      total.usd += call.cost
    } else {
      total.unknown++
    }
  }
  total.cny = Number(total.cny.toPrecision(14))
  total.usd = Number(total.usd.toPrecision(14))
  return total
}
