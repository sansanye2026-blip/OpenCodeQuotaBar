// Render the README boards directly from the offline Solid demo. No network, user data or app profile.
import { chromium } from "playwright-core"
import { readFile, mkdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import assert from "node:assert/strict"

const here = name => fileURLToPath(new URL(name, import.meta.url))
const read = name => readFile(here(name), "utf8")
const proof = process.argv.includes("--proof")
const out = proof ? "proofs/" : "../images/"
await mkdir(here(out), {recursive:true})
const browser = await chromium.launch(process.env.CHROME_PATH
  ? {executablePath:process.env.CHROME_PATH} : {channel:"chrome"})
try {
  const ctx = await browser.newContext({viewport:{width:1200,height:900}, reducedMotion:"reduce",
    colorScheme:"light", locale:"zh-CN", timezoneId:"Asia/Shanghai", deviceScaleFactor:proof ? 1 : 2,
    offline:true, serviceWorkers:"block"})
  const app = await ctx.newPage()
  app.setDefaultTimeout(5000)
  await app.clock.setFixedTime(new Date("2026-12-12T18:42:00+08:00"))
  await app.goto(new URL("../../demo/preview.html",import.meta.url).href)
  const pick = sel => app.locator(sel).first()
  const part = sel => pick(sel).evaluate(el=>el.outerHTML)
  const txt = sel => pick(sel).innerText()
  const click = sel => pick(sel).click()
  const scene = async name => {
    await app.selectOption("select",name)
    await app.waitForTimeout(110)
  }
  const data = {icon: await part(".demo-brand i svg")}
  data.overview = await part(".sq-panel:has(.sq-amount)")
  data.meter = await part("#meter")
  data.spent = await txt(".sq-amount")
  data.split = await part(".sq-split")
  data.trend = await part(".sq-trend")
  await pick(".sq-day:nth-child(6)").hover()
  data.selected = await part(".sq-trend")
  await click(".sq-day:nth-child(6)")
  assert((await txt(".sq-dayfilter")).includes("清除日期"))
  data.filter = await part(".sq-dayfilter")
  await click(".sq-dayfilter button")
  await click(".sq-sort")
  await app.waitForSelector(".sq-sort[aria-pressed=true]")
  data.details = await part(".sq-panel")
  data.sort = await part(".sq-filters")
  await click(".sq-entry")
  data.entry = await part(".sq-entry[aria-expanded=true]")
  await click(".sq-tabs button:first-of-type")
  for (const mode of ["regular","warning","over"]) {
    await scene(mode)
    data[mode] = await part(".sq-budget")
    data[mode+"Pct"] = Math.round(100 * Number(data.spent.slice(1)) / Number((await txt(".sq-budget span")).split("¥")[1]))
    console.log(mode, data.spent, await txt(".sq-budget"),data[mode+"Pct"])
  }
  assert(data.warningPct>=85 && data.warningPct<100 && data.overPct>100)
  await scene("review")
  data.mixed = await part(".sq-figure")
  await app.close()
  let copy = 0
  const template = (await read("boards.html")).replace(/\{\{(\w+)\}\}/g, (_, key)=>{
    assert(data[key]!==undefined,key)
    return key === "overview" ? data[key].replaceAll("quota-blue", "board-blue-" + copy++) : data[key]
  })
  const page = await ctx.newPage()
  await page.setContent('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>'+
    await read("../../src/quota.css")+'\n'+await read("boards.css")+'</style><body>'+template+'</body></html>')
  await page.evaluate(()=>document.fonts.ready)
  for(const board of await page.locator(".board").all()) {
    const id = await board.getAttribute("id")
    const issues = await board.evaluate(parent=>{
      const bounds = parent.getBoundingClientRect()
      const issues = []
      for (const el of parent.querySelectorAll("*")) {
        const r = el.getBoundingClientRect()
        if (r.width && (r.right>bounds.right+1 || r.left<bounds.left-1 ||
          r.top<bounds.top-1 || r.bottom>bounds.bottom+1 ||
          (el.matches(".sq-content,.sq-panel,.sq-model,h1,h2,h3,.explain") &&
          (el.scrollHeight>el.clientHeight+1 || el.scrollWidth>el.clientWidth+1)))) {
          issues.push([el.className,el.textContent.slice(0,18),el.scrollHeight-el.clientHeight])
        }
      }
      return issues
    })
    if (issues.length) console.warn(id,issues)
    if (!proof) assert.deepEqual(issues,[])
    await board.screenshot({path:here(out+id+".png"),animations:"disabled"})
    console.log(id,data.spent)
  }
} finally { await browser.close() }
