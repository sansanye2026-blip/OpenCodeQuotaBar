import type { Entry, Snapshot, Total } from "./contract"

const decimals = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 3 })
export function money(value: number | null, unit = "¥", exact = false) {
  if (value == null) return "—"
  if (exact) return unit + value.toFixed(6).replace(/(\.\d{2,}?)0+$/, "$1")
  if (value > 0 && value < 0.001) return "<" + unit + "0.001"
  return unit + decimals.format(value)
}

export function total(item: Total, exact = false) {
  const parts: string[] = []
  if (item.ledgerCalls || !item.calls) parts.push(money(item.cny, "¥", exact))
  if (item.usd > 0) parts.push(money(item.usd, "US$", exact))
  return parts.join(" + ") || "—"
}

export function latest(item: Entry | null, exact = false) {
  if (!item) return "—"
  if (item.cny != null) return money(item.cny, "¥", exact)
  return item.usd != null ? money(item.usd, "US$", exact) : "待核对"
}

export function stamp(value: number | null, alwaysDate = false) {
  if (!value) return "—"
  const date = new Date(value)
  const time = date.toTimeString().slice(0, 5)
  return !alwaysDate && date.toDateString() === new Date().toDateString()
    ? time : (date.getMonth() + 1) + "/" + date.getDate() + " " + time
}

export function syncStatus(data: Snapshot) {
  if (!data.local) return "本地用量读取失败"
  if (!data.enabled) return "仅显示本地记录"
  const sources = [data.charges, data.usage, data.walletStatus]
  const limited = sources.find(s => s.error === "limit" && s.retry)
  if (limited) return "查询受限，" + stamp(limited.retry) + " 重试"
  if (sources.some(s => s.error === "auth")) return "授权失效，请检查设置"
  if (sources.some(s => s.error === "local")) return "账单缓存写入失败"
  if (sources.some(s => s.error !== "none")) return "同步中断 · 显示已保存数据"
  if (sources.some(s => s.busy)) return "正在同步"
  return "更新于 " + stamp(data.charges.at)
}

export function label(data: Snapshot) {
  const components: string[] = []
  if (data.wallet != null) components.push("余额 " + money(data.wallet))
  else if (data.keyRemaining != null) components.push("密钥余 " + money(data.keyRemaining))
  if (data.local || data.project.calls) components.push("项目 " + total(data.project) + (data.project.unknown > 0 ? "*" : ""))
  if (data.latest && !data.compact) components.push("最近 " + latest(data.latest))
  return components.join("  ·  ") || "用量暂不可用"
}
