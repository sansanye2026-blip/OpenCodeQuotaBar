import { report } from "../src/report.ts"
import type { Call } from "../src/usage.ts"
import type { Feed, Scope, Snapshot } from "../src/contract.ts"

export const scenes = {
  regular: { name: "日常使用", budget: 80, wallet: 168.54 },
  review: { name: "混合币种与待核对", budget: 80, wallet: 86.40 },
  key: { name: "仅密钥额度", budget: null, wallet: null },
  warning: { name: "预算预警", budget: 48, wallet: 22.50 },
  over: { name: "预算已达", budget: 32, wallet: 0 },
  limited: { name: "同步受限", budget: 80, wallet: 168.54 },
}
export type Scene = keyof typeof scenes
export type Query = {
  scope: Scope; day: number | null; filter: "project" | "session" | "unknown"
  page: number; byCost: boolean; refresh: boolean
}
export function scopeFor(scene: Scene): Scope {
  return { session: "sample-" + scene, projectID: "studio", root: "/demo/studio", provider: "api-foo" }
}

// Seed all rows from a single timestamp. Older rows distinguish the seven-day subtotal
// from the full project. The date math also covers the first minute after midnight.
export function sample(scene: Scene, at = new Date()) {
  const scope = scopeFor(scene)
  const now = at.getTime()
  const calls: Call[] = []
  const ledger: Record<string, { id: string; cny: number }> = {}
  const models = ["Claude Sonnet 4.5", "GPT-5.1", "Gemini 2.5 Pro"]
  const start = (offset: number) => new Date(at.getFullYear(), at.getMonth(), at.getDate() - offset).getTime()
  for (const [days, count] of [8, 13, 5, 9, 3, 7, 4, 6].entries()) {
    const end = days ? start(days - 1) : now
    for (let i = 0; i < count; i++) {
      const n = calls.length
      const id = "demo-" + String(n).padStart(3, "0")
      const time = Math.floor(end - (end - start(days)) * (i + 0.015) / (count + 1))
      const local = scene === "review" && n % 8 === 3
      const pending = scene === "review" && n % 7 === 1
      calls.push({
        id, time, start: time - 3700, model: models[n % models.length],
        session: days < 2 && n % 3 !== 2 ? scope.session : "other-session",
        project: scope.projectID, directory: scope.root, provider: local ? "other" : scope.provider,
        input: 820 + n * 2371 % 8354, output: 530 + n * 133 % 2193,
        read: 8650 + n * 3571 % 40023, write: n % 5 ? 0 : 2118, compaction: n % 13 === 4,
        cost: local ? (12 + n % 11) / 100 : 0,
      })
      if (!pending && !local) ledger[id] = { id, cny: (148 + ((n + 3) * 479 % 1267)) / 1000 }
    }
  }
  return (query: Query, compact: boolean, budget: number | null, synced = now): Snapshot => {
    const usage = report(calls, query.scope, ledger, new Set([scope.provider]), query.filter,
      query.page, at, query.day, query.byCost)
    const feed: Feed = { at: synced, retry: null, busy: false, error: "none" }
    const limit = scene === "key"
    return {
      ...usage, compact, budget, provider: scope.provider, local: true, enabled: true,
      wallet: scenes[scene].wallet, keySpent: 129.67, keyLimit: limit ? 150 : null,
      keyRemaining: limit ? 20.33 : null, account: limit ? "unavailable" : "key", bound: false,
      usage: feed, walletStatus: limit ? { ...feed, at: null } : feed,
      charges: scene === "limited" ? {
        ...feed, error: "limit", at: synced - 18 * 60000, retry: synced + 5 * 60000,
      } : feed,
    }
  }
}
