// Run from anywhere with Node 22.18+ and the plugin's installed devDependencies.
import { readFile, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import assert from "node:assert/strict"

const root = fileURLToPath(new URL("./", import.meta.url))
const src = resolve(root, "../src")
const local = file => resolve(root, file)
const { build } = await import("vite")
const { default: solid } = await import("vite-plugin-solid")
const { default: ts } = await import("typescript")

// Only the two pure reducers belong in the browser. Do not bundle the DB / CLI code.
const file = resolve(src, "usage.ts")
const tree = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.Latest)
const reducers = tree.statements.filter(s => ts.isFunctionDeclaration(s) &&
  ["groupCalls", "summarize"].includes(s.name?.text))
assert.equal(reducers.length, 2, "Check the reducer exports in usage.ts")

const result = await build({
  configFile: false, envFile: false, root, publicDir: false,
  plugins: [{
    name: "offline-host",
    enforce: "pre",
    resolveId(id, importer) {
      if (importer === resolve(src, "gui.tsx") &&
          ["@opencode/plugin/gui", "./main", "./contract"].includes(id)) return "\0offline-host"
    },
    load(id) {
      if (id === file) return reducers.map(fn => fn.getText(tree)).join("\n")
      if (id === "\0offline-host") return `
        export const Plugin = { define: spec => spec }
        export const ComposerPill = "pill", Style = "style", main = null, Meter = null
      `
    },
  }, solid()],
  resolve: { dedupe: ["solid-js"] },
  build: {
    write: false, target: "es2022", minify: "esbuild",
    lib: { entry: local("demo.tsx"), name: "QuotaPreview", formats: ["iife"] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const { output } = Array.isArray(result) ? result[0] : result
assert.equal(output.length, 1)
const [bundle] = output
assert.deepEqual(bundle.imports, [])
assert.deepEqual(bundle.dynamicImports, [])
for (const id of Object.keys(bundle.modules)) {
  if (id.startsWith(src + "/")) assert(["gui.tsx", "format.ts", "quota.css?raw", "meter.svg?raw", "quota.svg?raw", "usage.ts", "report.ts"]
    .includes(id.slice(src.length + 1)), "Unexpected plugin module " + id)
}
const code = bundle.code
assert.doesNotMatch(code, /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(|\/Users\/|(?:sqlite3|session_message|execFile)/)
assert.match(code, /\.sq-panel/)
assert.match(code, /演示数据/)
new Function(code) // Parse without running or opening a browser.
const inline = code.replace(/<\/script/gi, "<\\/script")
const hash = createHash("sha256").update(inline).digest("base64")
const license = await readFile(new URL("LICENSE", import.meta.resolve("solid-js/package.json")), "utf8")
assert.doesNotMatch(license, /-->/)
const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; script-src-attr 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>API 额度条 · OpenCode 离线预览 · 演示数据</title>
<style>${await readFile(local("demo.css"), "utf8")}</style>
</head><body><main id="app"></main><noscript>请启用 JavaScript 查看离线演示。</noscript>
<!-- solid-js
${license}-->
<script>${inline}</script></body></html>\n`
await writeFile(local("preview.html"), html)
console.log("preview.html  " + (Buffer.byteLength(html)/1024).toFixed(1) + " KiB")
