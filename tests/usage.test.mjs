import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { groupCalls, readCalls, reconcile, summarize } from "../src/usage.ts"

const call = {
  id: "v2:1", session: "A", project: "git", directory: "/project", provider: "api-foo",
  model: "opus", time: 1_050_000, start: 1_000_000, input: 3, output: 1121, read: 32100, write: 705,
  cost: 0, compaction: false,
}
const log = { ...call, id: "api.foo:v2:abc", cny: 0.25, time: 1_020_000 }
const second = { ...call, id: "v2:2", session: "B", directory: "/worktree", input: 5 }
const secondLog = { ...log, id: "api.foo:v2:def", input: 5, cny: 0.35 }

test("rebuilds old list-position IDs without dropping older charges or counting rows twice", () => {
  const previous = {
    [call.id]: { id: "api.foo:1", cny: 0.25 },
    archived: { id: "api.foo:2", cny: 0.17 },
  }
  const result = reconcile([call, second], [secondLog, log], previous)
  assert.deepEqual(result, {
    [call.id]: { id: log.id, cny: log.cny },
    [second.id]: { id: secondLog.id, cny: secondLog.cny },
    archived: previous.archived,
  })
  assert.equal(reconcile([call, second], [log, secondLog], result), result)
  assert.equal(reconcile([call], [{ ...log, cny: .4 }], previous), previous)
  assert.equal(reconcile([call], [], previous), previous)
})

test("requires a single matching call and a single consistent bill, even when records overlap", () => {
  const copy = { ...call, id: "v2:copy", session: "other" }
  assert.deepEqual(reconcile([call, copy], [log], {}), {})
  assert.deepEqual(reconcile([call], [log, { ...log, id: "other" }], {}), {})
  assert.deepEqual(reconcile([call], [log, { ...log, cny: 1 }], {}), {})
  const result = reconcile([call], [log, log], {})
  assert.deepEqual(result, { [call.id]: { id: log.id, cny: log.cny } })
  assert.equal(reconcile([copy], [log], result), result)
  for (const key of ["model", "input", "output", "read", "write"]) {
    assert.deepEqual(reconcile([call], [{ ...log, [key]: key === "model" ? "other" : 0 }], {}), {})
  }
})

test("allows delayed streaming and delayed cached summaries, never arbitrary old or future bills", () => {
  const old = { ...log, time: call.start - 650_000 }
  assert.deepEqual(reconcile([call], [old], {}), {})
  const summary = { ...call, compaction: true }
  assert.equal(reconcile([summary], [old], {})[call.id].cny, log.cny)
  assert.deepEqual(reconcile([summary], [{ ...log, time: call.start - 960_000 }], {}), {})
  assert.deepEqual(reconcile([call], [{ ...log, time: call.time + 20_000 }], {}), {})
  assert.equal(reconcile([{ ...call, time: call.time + 150_000 }], [log], {})[call.id].cny, log.cny)
})

test("projects include sibling worktrees but exclude nested repositories and similarly named folders", () => {
  const nested = { ...call, id: "v2:3", session: "C", directory: "/project/nested", project: "other" }
  const plain = { ...call, id: "v1:4", session: "D", directory: "/project/src", project: "global" }
  const outside = { ...plain, id: "v1:5", session: "E", directory: "/project-copy" }
  const calls = [call, second, nested, plain, outside]
  assert.deepEqual(groupCalls(calls, "A", "/project/"), { session: [call], project: [call, second, plain] })
  assert.deepEqual(groupCalls(calls, "empty", "/project", "git").project, [call, second, plain])
  assert.deepEqual(groupCalls(calls, "empty", "/project", "global").project, [plain])
  assert.deepEqual(groupCalls(calls, "empty", "/").project, [])
  assert.deepEqual(groupCalls(calls, "empty", "").project, [])
})

test("reports partial and mixed currencies, preserving confirmed zeros", () => {
  const provider = new Set(["api-foo"])
  const external = { ...call, id: "external", cost: .125, provider: "other" }
  const ledger = { [call.id]: { id: log.id, cny: 0 } }
  assert.deepEqual(summarize([call, { ...second, cost: 55 }, external], ledger, provider), {
    cny: 0, usd: .125, ledgerCalls: 1, unknown: 1, calls: 3,
  })
})

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), "quota-测试-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const database = join(folder, "usage.db")
  const write = sql => execFileSync("/usr/bin/sqlite3", ["-init", "/dev/null", database], { input: sql })
  return { database, write }
}

const v2Schema = `
  CREATE TABLE session_v2(id TEXT PRIMARY KEY, project_id TEXT, directory TEXT);
  CREATE TABLE session_message(id TEXT PRIMARY KEY, session_id TEXT, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
  INSERT INTO session_v2 VALUES ('A','git','/project');
  INSERT INTO session_message VALUES ('1','A','assistant',80,120,
    '{"model":{"providerID":"api-foo","id":"opus"},"time":{"created":85,"completed":111},"tokens":{"input":20,"output":40,"reasoning":10,"cache":{"read":100,"write":6}}}');
  INSERT INTO session_message VALUES ('2','A','assistant',120,123,'{"time":{"created":121},"tokens":{"input":3}}');
  INSERT INTO session_message VALUES ('3','A','assistant',123,124,'invalid-json');
  INSERT INTO session_message VALUES ('4','A','compaction',140,151,'{"status":"completed","tokens":{"input":19,"output":5}}');
  INSERT INTO session_message VALUES ('5','A','compaction',155,159,'{"status":"failed","tokens":{"input":19,"output":5}}');
`
const v1Schema = `
  CREATE TABLE session(id TEXT PRIMARY KEY, project_id TEXT, directory TEXT);
  CREATE TABLE message(id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
  CREATE TABLE part(id TEXT PRIMARY KEY, message_id TEXT, time_created INTEGER, data TEXT);
  INSERT INTO session VALUES ('A','git','/project'), ('legacy','global','/older');
  INSERT INTO message VALUES ('migrated','A',70,100,'{"role":"assistant","time":{"completed":100},"tokens":{"input":9}}');
  INSERT INTO message VALUES ('old','legacy',10,12,'{"role":"assistant","modelID":"test","providerID":"other","time":{"completed":12},"tokens":{"input":2},"cost":0.3}');
  INSERT INTO part VALUES ('a','old',11,'{"type":"step-finish","cost":0.1,"tokens":{"input":1}}');
  INSERT INTO part VALUES ('b','old',12,'{"type":"step-finish","cost":0.2,"tokens":{"input":1}}');
  INSERT INTO message VALUES ('imported','legacy',12,20,'{"role":"assistant","time":{"completed":20},"tokens":{"output":7},"cost":0.4}');
`

test("reads V2-only databases, caches unchanged queries and invalidates on the next write", async t => {
  const { database, write } = fixture(t)
  write(v2Schema)
  const rows = await readCalls(database)
  assert.deepEqual(rows.map(row => row.id), ["v2:4", "v2:1"])
  assert.deepEqual(rows[1], { ...call, time: 111, start: 85, input: 20, output: 50, read: 100, write: 6 })
  assert.equal(rows[0].compaction, true)
  assert.equal(await readCalls(database), rows)
  write("DELETE FROM session_message WHERE id = '1'")
  assert.equal((await readCalls(database)).length, 1)
})

test("uses V1 steps once, keeps imported messages, and never double-counts migrated sessions", async t => {
  const { database, write } = fixture(t)
  write(v1Schema)
  const v1 = await readCalls(database)
  assert.deepEqual(v1.map(row => row.id), ["v1msg:migrated", "v1msg:imported", "v1:b", "v1:a"])
  write(v2Schema)
  const combined = await readCalls(database)
  assert.deepEqual(combined.map(row => row.id), ["v2:4", "v2:1", "v1msg:imported", "v1:b", "v1:a"])
  assert.equal(summarize(combined, {}, new Set()).usd, .7)
})

test("sees committed changes held only in an open WAL", async t => {
  const { DatabaseSync } = await import("node:sqlite")
  const { database, write } = fixture(t)
  write(v2Schema)
  const writer = new DatabaseSync(database)
  try {
    writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0")
    const first = await readCalls(database)
    writer.exec("DELETE FROM session_message WHERE id = '4'")
    const second = await readCalls(database)
    assert.equal(first.length, 2)
    assert.deepEqual(second.map(row => row.id), ["v2:1"])
    assert.equal(await readCalls(database), second)
  } finally {
    writer.close()
  }
})
