import assert from "node:assert/strict"
import { test } from "node:test"
import { budgetScope, entry, report } from "../src/report.ts"
import { label, latest, money, stamp, syncStatus, total } from "../src/format.ts"

const now = new Date(2026, 0, 3, 12, 34, 56)
const scope = { session: "chat", root: "/project", projectID: "repo", provider: "api-foo" }
const providers = new Set([scope.provider])
const empty = { cny: 0, usd: 0, ledgerCalls: 0, unknown: 0, calls: 0 }
const feed = { error: "none", busy: false, retry: null, at: now.getTime() }

function call(id, fields = {}) {
  const time = now.getTime() - id * 1000
  return {
    id: "msg-" + id, session: scope.session, project: scope.projectID, directory: scope.root,
    provider: scope.provider, model: "model-" + id, input: 120, output: 25, read: 400, write: 18,
    time, start: time - 900, compaction: false, cost: 0, ...fields,
  }
}

function ledger(...charges) {
  return Object.fromEntries(charges.map(([id, cny]) => ["msg-" + id, { id: "stable-" + id, cny }]))
}

function snapshot(fields = {}) {
  return {
    local: true, enabled: true, wallet: null, keyRemaining: null, compact: false,
    charges: feed, walletStatus: feed, usage: feed,
    ...report([], scope, {}, providers, "project", 0, now),
    ...fields,
  }
}

test("daily drill-down agrees with the chart and sorting never mixes CNY with USD", () => {
  const midnight = new Date(2026, 0, 3).getTime()
  const rows = [call(1), call(2, { provider: "other", cost: 9 }), call(3), call(4),
    call(5, { time: midnight - 1 }), call(6, { time: midnight }), call(7, { time: now.getTime() + 1 })]
  const charges = ledger([1, .12], [3, .40], [5, .80], [6, 0], [7, 100])
  const sorted = report(rows, scope, charges, providers, "project", 0, now, midnight, true)
  assert.deepEqual(sorted.rows.map(x => x.id), ["msg-3", "msg-1", "msg-6", "msg-2", "msg-4"])
  assert.equal(sorted.count, sorted.today.calls)
  assert.equal(sorted.latest.id, "msg-1")
  const pending = report(rows, scope, charges, providers, "unknown", 0, now, midnight, false)
  assert.equal(pending.count, 1)
  assert.equal(pending.rows[0].id, "msg-4")
})

test("five-row pages clamp after filtering without changing project or conversation totals", () => {
  const calls = Array.from({ length: 12 }, (_, id) => call(id, { session: id % 2 ? "other" : "chat" }))
  const charges = ledger([0, .12], [1, .09], [3, .03])
  const list = (filter, page) => report(calls, scope, charges, providers, filter, page, now)
  const first = list("project", -3)
  assert.equal(first.page, 0)
  assert.equal(first.count, 12)
  assert.equal(first.rows.length, 5)
  assert.equal(first.rows[0].model, "model-0")
  const last = list("project", 99)
  assert.equal(last.page, 2)
  assert.deepEqual(last.rows.map(row => row.model), ["model-10", "model-11"])
  const session = list("session", 1.4)
  assert.equal(session.page, 1)
  assert.equal(session.count, 6)
  assert.deepEqual(session.rows.map(row => row.model), ["model-10"])
  const pending = list("unknown", 0)
  assert.equal(pending.count, 9)
  assert.deepEqual(pending.rows.map(row => row.model), ["model-2", "model-4", "model-5", "model-6", "model-7"])
  for (const view of [last, session, pending]) {
    assert.deepEqual(view.project, first.project)
    assert.deepEqual(view.session, first.session)
    assert.deepEqual(view.latest, first.latest)
    assert.deepEqual(view.daily, first.daily)
  }
})

test("latest skips an unbilled response, considers confirmed zero and never leaks a neighbouring chat", () => {
  const calls = [call(0, { session: "other" }), call(1, { cost: 12 }), call(2, { compaction: true }), call(3)]
  const charges = ledger([0, 5], [2, 0], [3, 3])
  const result = report(calls, scope, charges, providers, "unknown", 0, now)
  assert.deepEqual(result.latest, {
    id: "msg-2", model: "model-2", time: calls[2].time, cny: 0, usd: null, compact: true,
    input: 120, output: 25, read: 400, write: 18,
  })
  assert.equal(result.count, 1)
  assert.equal(latest(result.rows[0]), "待核对")
  assert.equal(latest(result.latest), "¥0.00")
  assert.equal(report(calls.slice(0, 2), scope, charges, providers, "project", 0, now).latest, null)
})

test("calendar days span the new year, include local midnight and exclude dates outside the window", () => {
  const midnight = new Date(2026, 0, 3).getTime()
  const firstDay = new Date(2025, 11, 28).getTime()
  const calls = [
    call(1, { time: now.getTime() + 1000 }), call(2, { time: now.getTime() }),
    call(3, { time: midnight }), call(4, { time: midnight - 1 }),
    call(5, { time: firstDay }), call(6, { time: firstDay - 1 }),
  ]
  const result = report(calls, scope, ledger([1, 1], [2, 2], [4, 4], [5, 5], [6, 6]), providers, "project", 0, now)
  assert.deepEqual(result.daily.map(day => day.date), Array.from({ length: 7 }, (_, i) => new Date(2025, 11, 28 + i).getTime()))
  assert.deepEqual(result.daily.map(day => day.total.cny), [5, 0, 0, 0, 0, 4, 2])
  assert.deepEqual(result.today, { ...empty, cny: 2, ledgerCalls: 1, unknown: 1, calls: 2 })
  assert.equal(result.project.calls, 6)
})

test("an empty chat keeps the selected repository and its worktrees while excluding neighbouring projects", () => {
  const calls = [
    call(0, { session: "existing" }),
    call(1, { directory: "/worktree", session: "sandbox" }),
    call(2, { directory: "/project/other-repo", session: "nested", project: "nested" }),
    call(3, { directory: "/project-copy", session: "outside", project: "global" }),
  ]
  const result = report(calls, scope, ledger([0, .10], [1, .20], [2, .30], [3, .40]), providers, "session", 4, now)
  assert.deepEqual(result.session, empty)
  assert.deepEqual(result.project, { ...empty, cny: .3, calls: 2, ledgerCalls: 2 })
  assert.equal(result.count, 0)
  assert.equal(result.page, 0)
  assert.deepEqual(result.rows, [])
  assert.equal(result.latest, null)
})

test("budget follows project identity across providers and worktrees, with path isolation for global sessions", () => {
  assert.equal(budgetScope(scope), budgetScope({ ...scope, session: "other", provider: "different", root: "/worktree" }))
  assert.notEqual(budgetScope(scope), budgetScope({ ...scope, projectID: "another" }))
  const global = { ...scope, projectID: "global" }
  assert.equal(budgetScope(global), budgetScope({ ...scope, projectID: "" }))
  assert.notEqual(budgetScope(global), budgetScope({ ...global, root: "/project/other" }))
  assert.notEqual(budgetScope(global), budgetScope({ ...scope, projectID: scope.root }))
})

test("amounts preserve tiny costs, exact digits and independent CNY and USD totals", () => {
  assert.equal(money(null), "—")
  assert.equal(money(.000006), "<¥0.001")
  assert.equal(money(.000006, "¥", true), "¥0.000006")
  assert.equal(money(12345.6789), "¥12,345.679")
  assert.equal(money(24.1, "¥", true), "¥24.10")
  assert.equal(total(empty), "¥0.00")
  assert.equal(total({ ...empty, calls: 1, unknown: 1 }), "—")
  const external = call(1, { provider: "other", cost: .012345 })
  const mixed = report([external, call(2)], scope, ledger([2, .153456]), providers, "project", 0, now)
  assert.equal(total(mixed.project), "¥0.153 + US$0.012")
  assert.equal(total(mixed.project, true), "¥0.153456 + US$0.012345")
  assert.equal(latest(mixed.latest, true), "US$0.012345")
  assert.equal(total(report([external], scope, {}, providers, "project", 0, now).project), "US$0.012")
  assert.equal(total(report([call(2)], scope, ledger([2, .15]), providers, "project", 0, now).project), "¥0.15")
})

test("compact summary respects a zero wallet, falls back to the key and marks incomplete totals", () => {
  const data = snapshot({
    wallet: 0, keyRemaining: 6.5, latest: entry(call(1), ledger([1, .01]), providers),
    project: { ...empty, cny: 1.23, calls: 2, ledgerCalls: 1, unknown: 1 },
  })
  assert.equal(label(data), "余额 ¥0.00  ·  项目 ¥1.23*  ·  最近 ¥0.01")
  assert.equal(label({ ...data, compact: true, wallet: null }), "密钥余 ¥6.50  ·  项目 ¥1.23*")
  assert.equal(label(snapshot({ local: false })), "用量暂不可用")
  assert.equal(latest(null), "—")
})

test("sync messages cover saved data, independent sources, retry time and missing configuration", () => {
  assert.equal(stamp(null), "—")
  assert.equal(stamp(now.getTime(), true), "1/3 12:34")
  assert.equal(syncStatus(snapshot({ local: false })), "本地用量读取失败")
  assert.equal(syncStatus(snapshot({ enabled: false })), "仅显示本地记录")
  assert.equal(syncStatus(snapshot({ walletStatus: { ...feed, error: "auth" } })), "授权失效，请检查设置")
  assert.equal(syncStatus(snapshot({ charges: { ...feed, error: "network" } })), "同步中断 · 显示已保存数据")
  assert.equal(syncStatus(snapshot({ charges: { ...feed, error: "local" } })), "账单缓存写入失败")
  assert.equal(syncStatus(snapshot({ usage: { ...feed, busy: true } })), "正在同步")
  assert.equal(syncStatus(snapshot()), "更新于 " + stamp(feed.at))
  const limited = snapshot({ usage: { ...feed, error: "limit", retry: now.getTime() } })
  assert.equal(syncStatus(limited), "查询受限，" + stamp(now.getTime()) + " 重试")
})
