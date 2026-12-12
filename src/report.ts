import type { Entry, Scope, Snapshot } from "./contract"
import type { Call, Ledger } from "./usage"
import { groupCalls, summarize } from "./usage.ts"

export function entry(call: Call, ledger: Ledger, providers: Set<string>): Entry {
  const charge = ledger[call.id]
  return {
    id: call.id,
    model: call.model,
    time: call.time,
    input: call.input,
    output: call.output,
    read: call.read,
    write: call.write,
    compact: !!call.compaction,
    cny: charge?.cny ?? null,
    usd: !charge && !providers.has(call.provider) && call.cost > 0 ? call.cost : null,
  }
}

export function budgetScope(scope: Scope) {
  return scope.projectID && scope.projectID !== "global" ? "project:" + scope.projectID : "path:" + scope.root
}

export function report(
  calls: Call[], scope: Scope, ledger: Ledger, providers: Set<string>,
  filter: "project" | "session" | "unknown", page: number, now = new Date(),
  day: number | null = null, byCost = false,
) {
  const { project, session } = groupCalls(calls, scope.session, scope.root, scope.projectID)
  const summarizeCalls = (items: Call[]) => summarize(items, ledger, providers)
  const known = (call: Call) => !!ledger[call.id] || (!providers.has(call.provider) && call.cost > 0)
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i)
    return { date: date.getTime(), calls: [] as Call[] }
  })
  for (const call of project) {
    if (call.time < days[0].date || call.time > now.getTime()) continue
    for (let i = 6; i >= 0; i--) {
      if (call.time < days[i].date) continue
      days[i].calls.push(call)
      break
    }
  }
  const daily = days.map(day => ({ date: day.date, total: summarizeCalls(day.calls) }))
  const last = session.find(known)
  let items = filter === "session" ? session : filter === "unknown" ? project.filter(call => !known(call)) : project
  if (day !== null) {
    const end = new Date(day)
    end.setDate(end.getDate() + 1)
    items = items.filter(call => call.time >= day && call.time < end.getTime() && call.time <= now.getTime())
  }
  if (byCost) {
    // Sort within each currency, without comparing dollar prices against yuan.
    items = [...items].sort((a, b) => {
      const ac = ledger[a.id], bc = ledger[b.id]
      if (ac && bc) return bc.cny - ac.cny
      if (ac || bc) return ac ? -1 : 1
      return (known(b) ? b.cost : -1) - (known(a) ? a.cost : -1)
    })
  }
  const size = 5
  const index = Math.min(Math.max(0, Math.trunc(page)), Math.max(0, Math.ceil(items.length / size) - 1))
  return {
    session: summarizeCalls(session),
    project: summarizeCalls(project),
    daily,
    today: daily[6].total,
    latest: last ? entry(last, ledger, providers) : null,
    rows: items.slice(index * size, index * size + size).map(item => entry(item, ledger, providers)),
    count: items.length,
    page: index,
  } satisfies Partial<Snapshot>
}
