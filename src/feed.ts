import type { Feed } from "./contract"

export class Source<T> {
  value: T | undefined
  at: number | null = null
  retry = 0
  error: Feed["error"] = "none"
  pending: Promise<void> | undefined
  private next = 0
  private lastTry = 0
  private failures = 0

  constructor(saved?: { value: T; at: number }, retry = 0, freshFor = 0) {
    this.value = saved?.value
    this.at = saved?.at ?? null
    if (saved && saved.at <= Date.now()) {
      this.next = saved.at + freshFor
      this.lastTry = saved.at
    }
    this.retry = retry
    if (retry > Date.now()) this.error = "limit"
  }

  state(): Feed {
    return { at: this.at, retry: this.retry || null, busy: !!this.pending, error: this.error }
  }

  // Each source has its own cooldown. Overlapping windows share one in-flight read.
  refresh(options: {
    force: boolean
    read: () => Promise<T>
    commit: (value: T, at: number) => void
    changed: () => void
    throttled: (until: number) => void
    active: () => boolean
    interval: number
    latestCall?: number
  }) {
    const now = Date.now()
    if (this.pending || now < this.retry || now - this.lastTry < 15_000) return this.pending
    // A new local completion can shorten the quiet polling interval, never a retry delay.
    const recent = this.error === "none" && this.at !== null && (options.latestCall ?? 0) > this.at
      && (options.latestCall ?? 0) <= now && now - this.at >= 30_000
    if (!options.force && now < this.next && !recent) return
    this.lastTry = now
    this.pending = Promise.resolve().then(options.read).then(value => {
      if (!options.active()) return
      const at = Date.now()
      this.at = at
      this.next = at + options.interval
      this.value = value
      this.error = "none"
      this.retry = 0
      this.failures = 0
      try { options.commit(value, at) } catch { this.error = "local" }
    }, (cause: {status?: number; retryAfter?: number} | undefined) => {
      if (!options.active()) return
      const status = cause?.status
      this.failures++
      this.next = Date.now() + Math.min(300_000, 30_000 * 2 ** Math.min(this.failures - 1, 4))
      if (status === 429) {
        this.error = "limit"
        this.retry = Date.now() + Math.max(90_000, cause?.retryAfter || 0)
        this.next = this.retry
        try { options.throttled(this.retry) } catch { /* The in-memory cooldown still applies. */ }
      } else {
        this.retry = 0
        this.error = status === 401 || status === 403 ? "auth" : status === 502 ? "format" : "network"
      }
    }).finally(() => {
      this.pending = undefined
      if (options.active()) options.changed()
    })
    return this.pending
  }
}
