"use strict";
Object.defineProperties(exports, { __esModule: { value: true }, [Symbol.toStringTag]: { value: "Module" } });
const web = require("solid-js/web");
const gui$1 = require("@opencode/plugin/gui");
const solidJs = require("solid-js");
const effect = require("effect");
const node_crypto = require("node:crypto");
const node_os = require("node:os");
const node_path = require("node:path");
const electron = require("electron");
const promises = require("node:fs/promises");
const node_child_process = require("node:child_process");
const node_url = require("node:url");
const node_util = require("node:util");
const number = effect.Schema.Number;
const nullable$1 = effect.Schema.NullOr(number);
const Total = effect.Schema.Struct({
  cny: number,
  usd: number,
  ledgerCalls: number,
  unknown: number,
  calls: number
});
const Entry = effect.Schema.Struct({
  id: effect.Schema.String,
  model: effect.Schema.String,
  time: number,
  input: number,
  output: number,
  read: number,
  write: number,
  compact: effect.Schema.Boolean,
  cny: nullable$1,
  usd: nullable$1
});
const Scope = effect.Schema.Struct({
  session: effect.Schema.String,
  projectID: effect.Schema.String,
  root: effect.Schema.String,
  provider: effect.Schema.String
});
const feed = effect.Schema.Struct({
  at: nullable$1,
  retry: nullable$1,
  busy: effect.Schema.Boolean,
  error: effect.Schema.Literals(["none", "network", "limit", "auth", "format", "local"])
});
const Snapshot = effect.Schema.Struct({
  project: Total,
  session: Total,
  today: Total,
  daily: effect.Schema.Array(effect.Schema.Struct({ date: number, total: Total })),
  latest: effect.Schema.NullOr(Entry),
  local: effect.Schema.Boolean,
  provider: effect.Schema.String,
  wallet: nullable$1,
  keySpent: nullable$1,
  keyRemaining: nullable$1,
  keyLimit: nullable$1,
  account: effect.Schema.Literals(["key", "manual", "unavailable"]),
  bound: effect.Schema.Boolean,
  enabled: effect.Schema.Boolean,
  usage: feed,
  charges: feed,
  walletStatus: feed,
  budget: nullable$1,
  compact: effect.Schema.Boolean,
  rows: effect.Schema.Array(Entry),
  count: number,
  page: number
});
const Meter = gui$1.Ipc.define({
  id: "sansanye-quota-bar.v2.1",
  events: { updated: effect.Schema.Boolean },
  methods: {
    snapshot: {
      input: effect.Schema.Struct({
        scope: Scope,
        refresh: effect.Schema.Boolean,
        filter: effect.Schema.Literals(["project", "session", "unknown"]),
        day: nullable$1,
        byCost: effect.Schema.Boolean,
        page: number
      }),
      output: Snapshot
    },
    budget: { input: effect.Schema.Struct({ scope: Scope, value: nullable$1 }), output: effect.Schema.Boolean },
    compact: { input: effect.Schema.Boolean, output: effect.Schema.Boolean },
    connect: {
      input: effect.Schema.Struct({ user: effect.Schema.String, token: effect.Schema.String, provider: effect.Schema.String }),
      output: effect.Schema.Literals(["ready", "denied", "network", "storage", "canceled"])
    },
    disconnect: { output: effect.Schema.Boolean }
  }
});
const decimals = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
function money(value, unit = "¥", exact = false) {
  if (value == null) return "—";
  if (exact) return unit + value.toFixed(6).replace(/(\.\d{2,}?)0+$/, "$1");
  if (value > 0 && value < 1e-3) return "<" + unit + "0.001";
  return unit + decimals.format(value);
}
function total(item, exact = false) {
  const parts = [];
  if (item.ledgerCalls || !item.calls) parts.push(money(item.cny, "¥", exact));
  if (item.usd > 0) parts.push(money(item.usd, "US$", exact));
  return parts.join(" + ") || "—";
}
function latest(item, exact = false) {
  if (!item) return "—";
  if (item.cny != null) return money(item.cny, "¥", exact);
  return item.usd != null ? money(item.usd, "US$", exact) : "待核对";
}
function stamp$1(value, alwaysDate = false) {
  if (!value) return "—";
  const date = new Date(value);
  const time = date.toTimeString().slice(0, 5);
  return !alwaysDate && date.toDateString() === (/* @__PURE__ */ new Date()).toDateString() ? time : date.getMonth() + 1 + "/" + date.getDate() + " " + time;
}
function syncStatus(data) {
  if (!data.local) return "本地用量读取失败";
  if (!data.enabled) return "仅显示本地记录";
  const sources = [data.charges, data.usage, data.walletStatus];
  const limited = sources.find((s) => s.error === "limit" && s.retry);
  if (limited) return "查询受限，" + stamp$1(limited.retry) + " 重试";
  if (sources.some((s) => s.error === "auth")) return "授权失效，请检查设置";
  if (sources.some((s) => s.error === "local")) return "账单缓存写入失败";
  if (sources.some((s) => s.error !== "none")) return "同步中断 · 显示已保存数据";
  if (sources.some((s) => s.busy)) return "正在同步";
  return "更新于 " + stamp$1(data.charges.at);
}
function label(data) {
  const components = [];
  if (data.wallet != null) components.push("余额 " + money(data.wallet));
  else if (data.keyRemaining != null) components.push("密钥余 " + money(data.keyRemaining));
  if (data.local || data.project.calls) components.push("项目 " + total(data.project) + (data.project.unknown > 0 ? "*" : ""));
  if (data.latest && !data.compact) components.push("最近 " + latest(data.latest));
  return components.join("  ·  ") || "用量暂不可用";
}
var Space_Separator = /[\u1680\u2000-\u200A\u202F\u205F\u3000]/;
var ID_Start = /[\xAA\xB5\xBA\xC0-\xD6\xD8-\xF6\xF8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC\u02EE\u0370-\u0374\u0376\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1\u03A3-\u03F5\u03F7-\u0481\u048A-\u052F\u0531-\u0556\u0559\u0561-\u0587\u05D0-\u05EA\u05F0-\u05F2\u0620-\u064A\u066E\u066F\u0671-\u06D3\u06D5\u06E5\u06E6\u06EE\u06EF\u06FA-\u06FC\u06FF\u0710\u0712-\u072F\u074D-\u07A5\u07B1\u07CA-\u07EA\u07F4\u07F5\u07FA\u0800-\u0815\u081A\u0824\u0828\u0840-\u0858\u0860-\u086A\u08A0-\u08B4\u08B6-\u08BD\u0904-\u0939\u093D\u0950\u0958-\u0961\u0971-\u0980\u0985-\u098C\u098F\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09BD\u09CE\u09DC\u09DD\u09DF-\u09E1\u09F0\u09F1\u09FC\u0A05-\u0A0A\u0A0F\u0A10\u0A13-\u0A28\u0A2A-\u0A30\u0A32\u0A33\u0A35\u0A36\u0A38\u0A39\u0A59-\u0A5C\u0A5E\u0A72-\u0A74\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0ABD\u0AD0\u0AE0\u0AE1\u0AF9\u0B05-\u0B0C\u0B0F\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B3D\u0B5C\u0B5D\u0B5F-\u0B61\u0B71\u0B83\u0B85-\u0B8A\u0B8E-\u0B90\u0B92-\u0B95\u0B99\u0B9A\u0B9C\u0B9E\u0B9F\u0BA3\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BD0\u0C05-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3D\u0C58-\u0C5A\u0C60\u0C61\u0C80\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBD\u0CDE\u0CE0\u0CE1\u0CF1\u0CF2\u0D05-\u0D0C\u0D0E-\u0D10\u0D12-\u0D3A\u0D3D\u0D4E\u0D54-\u0D56\u0D5F-\u0D61\u0D7A-\u0D7F\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD\u0DC0-\u0DC6\u0E01-\u0E30\u0E32\u0E33\u0E40-\u0E46\u0E81\u0E82\u0E84\u0E87\u0E88\u0E8A\u0E8D\u0E94-\u0E97\u0E99-\u0E9F\u0EA1-\u0EA3\u0EA5\u0EA7\u0EAA\u0EAB\u0EAD-\u0EB0\u0EB2\u0EB3\u0EBD\u0EC0-\u0EC4\u0EC6\u0EDC-\u0EDF\u0F00\u0F40-\u0F47\u0F49-\u0F6C\u0F88-\u0F8C\u1000-\u102A\u103F\u1050-\u1055\u105A-\u105D\u1061\u1065\u1066\u106E-\u1070\u1075-\u1081\u108E\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u1248\u124A-\u124D\u1250-\u1256\u1258\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16EE-\u16F8\u1700-\u170C\u170E-\u1711\u1720-\u1731\u1740-\u1751\u1760-\u176C\u176E-\u1770\u1780-\u17B3\u17D7\u17DC\u1820-\u1877\u1880-\u1884\u1887-\u18A8\u18AA\u18B0-\u18F5\u1900-\u191E\u1950-\u196D\u1970-\u1974\u1980-\u19AB\u19B0-\u19C9\u1A00-\u1A16\u1A20-\u1A54\u1AA7\u1B05-\u1B33\u1B45-\u1B4B\u1B83-\u1BA0\u1BAE\u1BAF\u1BBA-\u1BE5\u1C00-\u1C23\u1C4D-\u1C4F\u1C5A-\u1C7D\u1C80-\u1C88\u1CE9-\u1CEC\u1CEE-\u1CF1\u1CF5\u1CF6\u1D00-\u1DBF\u1E00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2071\u207F\u2090-\u209C\u2102\u2107\u210A-\u2113\u2115\u2119-\u211D\u2124\u2126\u2128\u212A-\u212D\u212F-\u2139\u213C-\u213F\u2145-\u2149\u214E\u2160-\u2188\u2C00-\u2C2E\u2C30-\u2C5E\u2C60-\u2CE4\u2CEB-\u2CEE\u2CF2\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F\u2D80-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE\u2DD0-\u2DD6\u2DD8-\u2DDE\u2E2F\u3005-\u3007\u3021-\u3029\u3031-\u3035\u3038-\u303C\u3041-\u3096\u309D-\u309F\u30A1-\u30FA\u30FC-\u30FF\u3105-\u312E\u3131-\u318E\u31A0-\u31BA\u31F0-\u31FF\u3400-\u4DB5\u4E00-\u9FEA\uA000-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA61F\uA62A\uA62B\uA640-\uA66E\uA67F-\uA69D\uA6A0-\uA6EF\uA717-\uA71F\uA722-\uA788\uA78B-\uA7AE\uA7B0-\uA7B7\uA7F7-\uA801\uA803-\uA805\uA807-\uA80A\uA80C-\uA822\uA840-\uA873\uA882-\uA8B3\uA8F2-\uA8F7\uA8FB\uA8FD\uA90A-\uA925\uA930-\uA946\uA960-\uA97C\uA984-\uA9B2\uA9CF\uA9E0-\uA9E4\uA9E6-\uA9EF\uA9FA-\uA9FE\uAA00-\uAA28\uAA40-\uAA42\uAA44-\uAA4B\uAA60-\uAA76\uAA7A\uAA7E-\uAAAF\uAAB1\uAAB5\uAAB6\uAAB9-\uAABD\uAAC0\uAAC2\uAADB-\uAADD\uAAE0-\uAAEA\uAAF2-\uAAF4\uAB01-\uAB06\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB65\uAB70-\uABE2\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06\uFB13-\uFB17\uFB1D\uFB1F-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE70-\uFE74\uFE76-\uFEFC\uFF21-\uFF3A\uFF41-\uFF5A\uFF66-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF\uFFD2-\uFFD7\uFFDA-\uFFDC]|\uD800[\uDC00-\uDC0B\uDC0D-\uDC26\uDC28-\uDC3A\uDC3C\uDC3D\uDC3F-\uDC4D\uDC50-\uDC5D\uDC80-\uDCFA\uDD40-\uDD74\uDE80-\uDE9C\uDEA0-\uDED0\uDF00-\uDF1F\uDF2D-\uDF4A\uDF50-\uDF75\uDF80-\uDF9D\uDFA0-\uDFC3\uDFC8-\uDFCF\uDFD1-\uDFD5]|\uD801[\uDC00-\uDC9D\uDCB0-\uDCD3\uDCD8-\uDCFB\uDD00-\uDD27\uDD30-\uDD63\uDE00-\uDF36\uDF40-\uDF55\uDF60-\uDF67]|\uD802[\uDC00-\uDC05\uDC08\uDC0A-\uDC35\uDC37\uDC38\uDC3C\uDC3F-\uDC55\uDC60-\uDC76\uDC80-\uDC9E\uDCE0-\uDCF2\uDCF4\uDCF5\uDD00-\uDD15\uDD20-\uDD39\uDD80-\uDDB7\uDDBE\uDDBF\uDE00\uDE10-\uDE13\uDE15-\uDE17\uDE19-\uDE33\uDE60-\uDE7C\uDE80-\uDE9C\uDEC0-\uDEC7\uDEC9-\uDEE4\uDF00-\uDF35\uDF40-\uDF55\uDF60-\uDF72\uDF80-\uDF91]|\uD803[\uDC00-\uDC48\uDC80-\uDCB2\uDCC0-\uDCF2]|\uD804[\uDC03-\uDC37\uDC83-\uDCAF\uDCD0-\uDCE8\uDD03-\uDD26\uDD50-\uDD72\uDD76\uDD83-\uDDB2\uDDC1-\uDDC4\uDDDA\uDDDC\uDE00-\uDE11\uDE13-\uDE2B\uDE80-\uDE86\uDE88\uDE8A-\uDE8D\uDE8F-\uDE9D\uDE9F-\uDEA8\uDEB0-\uDEDE\uDF05-\uDF0C\uDF0F\uDF10\uDF13-\uDF28\uDF2A-\uDF30\uDF32\uDF33\uDF35-\uDF39\uDF3D\uDF50\uDF5D-\uDF61]|\uD805[\uDC00-\uDC34\uDC47-\uDC4A\uDC80-\uDCAF\uDCC4\uDCC5\uDCC7\uDD80-\uDDAE\uDDD8-\uDDDB\uDE00-\uDE2F\uDE44\uDE80-\uDEAA\uDF00-\uDF19]|\uD806[\uDCA0-\uDCDF\uDCFF\uDE00\uDE0B-\uDE32\uDE3A\uDE50\uDE5C-\uDE83\uDE86-\uDE89\uDEC0-\uDEF8]|\uD807[\uDC00-\uDC08\uDC0A-\uDC2E\uDC40\uDC72-\uDC8F\uDD00-\uDD06\uDD08\uDD09\uDD0B-\uDD30\uDD46]|\uD808[\uDC00-\uDF99]|\uD809[\uDC00-\uDC6E\uDC80-\uDD43]|[\uD80C\uD81C-\uD820\uD840-\uD868\uD86A-\uD86C\uD86F-\uD872\uD874-\uD879][\uDC00-\uDFFF]|\uD80D[\uDC00-\uDC2E]|\uD811[\uDC00-\uDE46]|\uD81A[\uDC00-\uDE38\uDE40-\uDE5E\uDED0-\uDEED\uDF00-\uDF2F\uDF40-\uDF43\uDF63-\uDF77\uDF7D-\uDF8F]|\uD81B[\uDF00-\uDF44\uDF50\uDF93-\uDF9F\uDFE0\uDFE1]|\uD821[\uDC00-\uDFEC]|\uD822[\uDC00-\uDEF2]|\uD82C[\uDC00-\uDD1E\uDD70-\uDEFB]|\uD82F[\uDC00-\uDC6A\uDC70-\uDC7C\uDC80-\uDC88\uDC90-\uDC99]|\uD835[\uDC00-\uDC54\uDC56-\uDC9C\uDC9E\uDC9F\uDCA2\uDCA5\uDCA6\uDCA9-\uDCAC\uDCAE-\uDCB9\uDCBB\uDCBD-\uDCC3\uDCC5-\uDD05\uDD07-\uDD0A\uDD0D-\uDD14\uDD16-\uDD1C\uDD1E-\uDD39\uDD3B-\uDD3E\uDD40-\uDD44\uDD46\uDD4A-\uDD50\uDD52-\uDEA5\uDEA8-\uDEC0\uDEC2-\uDEDA\uDEDC-\uDEFA\uDEFC-\uDF14\uDF16-\uDF34\uDF36-\uDF4E\uDF50-\uDF6E\uDF70-\uDF88\uDF8A-\uDFA8\uDFAA-\uDFC2\uDFC4-\uDFCB]|\uD83A[\uDC00-\uDCC4\uDD00-\uDD43]|\uD83B[\uDE00-\uDE03\uDE05-\uDE1F\uDE21\uDE22\uDE24\uDE27\uDE29-\uDE32\uDE34-\uDE37\uDE39\uDE3B\uDE42\uDE47\uDE49\uDE4B\uDE4D-\uDE4F\uDE51\uDE52\uDE54\uDE57\uDE59\uDE5B\uDE5D\uDE5F\uDE61\uDE62\uDE64\uDE67-\uDE6A\uDE6C-\uDE72\uDE74-\uDE77\uDE79-\uDE7C\uDE7E\uDE80-\uDE89\uDE8B-\uDE9B\uDEA1-\uDEA3\uDEA5-\uDEA9\uDEAB-\uDEBB]|\uD869[\uDC00-\uDED6\uDF00-\uDFFF]|\uD86D[\uDC00-\uDF34\uDF40-\uDFFF]|\uD86E[\uDC00-\uDC1D\uDC20-\uDFFF]|\uD873[\uDC00-\uDEA1\uDEB0-\uDFFF]|\uD87A[\uDC00-\uDFE0]|\uD87E[\uDC00-\uDE1D]/;
var ID_Continue = /[\xAA\xB5\xBA\xC0-\xD6\xD8-\xF6\xF8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC\u02EE\u0300-\u0374\u0376\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1\u03A3-\u03F5\u03F7-\u0481\u0483-\u0487\u048A-\u052F\u0531-\u0556\u0559\u0561-\u0587\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u05D0-\u05EA\u05F0-\u05F2\u0610-\u061A\u0620-\u0669\u066E-\u06D3\u06D5-\u06DC\u06DF-\u06E8\u06EA-\u06FC\u06FF\u0710-\u074A\u074D-\u07B1\u07C0-\u07F5\u07FA\u0800-\u082D\u0840-\u085B\u0860-\u086A\u08A0-\u08B4\u08B6-\u08BD\u08D4-\u08E1\u08E3-\u0963\u0966-\u096F\u0971-\u0983\u0985-\u098C\u098F\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09BC-\u09C4\u09C7\u09C8\u09CB-\u09CE\u09D7\u09DC\u09DD\u09DF-\u09E3\u09E6-\u09F1\u09FC\u0A01-\u0A03\u0A05-\u0A0A\u0A0F\u0A10\u0A13-\u0A28\u0A2A-\u0A30\u0A32\u0A33\u0A35\u0A36\u0A38\u0A39\u0A3C\u0A3E-\u0A42\u0A47\u0A48\u0A4B-\u0A4D\u0A51\u0A59-\u0A5C\u0A5E\u0A66-\u0A75\u0A81-\u0A83\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0ABC-\u0AC5\u0AC7-\u0AC9\u0ACB-\u0ACD\u0AD0\u0AE0-\u0AE3\u0AE6-\u0AEF\u0AF9-\u0AFF\u0B01-\u0B03\u0B05-\u0B0C\u0B0F\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B3C-\u0B44\u0B47\u0B48\u0B4B-\u0B4D\u0B56\u0B57\u0B5C\u0B5D\u0B5F-\u0B63\u0B66-\u0B6F\u0B71\u0B82\u0B83\u0B85-\u0B8A\u0B8E-\u0B90\u0B92-\u0B95\u0B99\u0B9A\u0B9C\u0B9E\u0B9F\u0BA3\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD0\u0BD7\u0BE6-\u0BEF\u0C00-\u0C03\u0C05-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3D-\u0C44\u0C46-\u0C48\u0C4A-\u0C4D\u0C55\u0C56\u0C58-\u0C5A\u0C60-\u0C63\u0C66-\u0C6F\u0C80-\u0C83\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBC-\u0CC4\u0CC6-\u0CC8\u0CCA-\u0CCD\u0CD5\u0CD6\u0CDE\u0CE0-\u0CE3\u0CE6-\u0CEF\u0CF1\u0CF2\u0D00-\u0D03\u0D05-\u0D0C\u0D0E-\u0D10\u0D12-\u0D44\u0D46-\u0D48\u0D4A-\u0D4E\u0D54-\u0D57\u0D5F-\u0D63\u0D66-\u0D6F\u0D7A-\u0D7F\u0D82\u0D83\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD\u0DC0-\u0DC6\u0DCA\u0DCF-\u0DD4\u0DD6\u0DD8-\u0DDF\u0DE6-\u0DEF\u0DF2\u0DF3\u0E01-\u0E3A\u0E40-\u0E4E\u0E50-\u0E59\u0E81\u0E82\u0E84\u0E87\u0E88\u0E8A\u0E8D\u0E94-\u0E97\u0E99-\u0E9F\u0EA1-\u0EA3\u0EA5\u0EA7\u0EAA\u0EAB\u0EAD-\u0EB9\u0EBB-\u0EBD\u0EC0-\u0EC4\u0EC6\u0EC8-\u0ECD\u0ED0-\u0ED9\u0EDC-\u0EDF\u0F00\u0F18\u0F19\u0F20-\u0F29\u0F35\u0F37\u0F39\u0F3E-\u0F47\u0F49-\u0F6C\u0F71-\u0F84\u0F86-\u0F97\u0F99-\u0FBC\u0FC6\u1000-\u1049\u1050-\u109D\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u1248\u124A-\u124D\u1250-\u1256\u1258\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u135D-\u135F\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16EE-\u16F8\u1700-\u170C\u170E-\u1714\u1720-\u1734\u1740-\u1753\u1760-\u176C\u176E-\u1770\u1772\u1773\u1780-\u17D3\u17D7\u17DC\u17DD\u17E0-\u17E9\u180B-\u180D\u1810-\u1819\u1820-\u1877\u1880-\u18AA\u18B0-\u18F5\u1900-\u191E\u1920-\u192B\u1930-\u193B\u1946-\u196D\u1970-\u1974\u1980-\u19AB\u19B0-\u19C9\u19D0-\u19D9\u1A00-\u1A1B\u1A20-\u1A5E\u1A60-\u1A7C\u1A7F-\u1A89\u1A90-\u1A99\u1AA7\u1AB0-\u1ABD\u1B00-\u1B4B\u1B50-\u1B59\u1B6B-\u1B73\u1B80-\u1BF3\u1C00-\u1C37\u1C40-\u1C49\u1C4D-\u1C7D\u1C80-\u1C88\u1CD0-\u1CD2\u1CD4-\u1CF9\u1D00-\u1DF9\u1DFB-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u203F\u2040\u2054\u2071\u207F\u2090-\u209C\u20D0-\u20DC\u20E1\u20E5-\u20F0\u2102\u2107\u210A-\u2113\u2115\u2119-\u211D\u2124\u2126\u2128\u212A-\u212D\u212F-\u2139\u213C-\u213F\u2145-\u2149\u214E\u2160-\u2188\u2C00-\u2C2E\u2C30-\u2C5E\u2C60-\u2CE4\u2CEB-\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F\u2D7F-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE\u2DD0-\u2DD6\u2DD8-\u2DDE\u2DE0-\u2DFF\u2E2F\u3005-\u3007\u3021-\u302F\u3031-\u3035\u3038-\u303C\u3041-\u3096\u3099\u309A\u309D-\u309F\u30A1-\u30FA\u30FC-\u30FF\u3105-\u312E\u3131-\u318E\u31A0-\u31BA\u31F0-\u31FF\u3400-\u4DB5\u4E00-\u9FEA\uA000-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA62B\uA640-\uA66F\uA674-\uA67D\uA67F-\uA6F1\uA717-\uA71F\uA722-\uA788\uA78B-\uA7AE\uA7B0-\uA7B7\uA7F7-\uA827\uA840-\uA873\uA880-\uA8C5\uA8D0-\uA8D9\uA8E0-\uA8F7\uA8FB\uA8FD\uA900-\uA92D\uA930-\uA953\uA960-\uA97C\uA980-\uA9C0\uA9CF-\uA9D9\uA9E0-\uA9FE\uAA00-\uAA36\uAA40-\uAA4D\uAA50-\uAA59\uAA60-\uAA76\uAA7A-\uAAC2\uAADB-\uAADD\uAAE0-\uAAEF\uAAF2-\uAAF6\uAB01-\uAB06\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB65\uAB70-\uABEA\uABEC\uABED\uABF0-\uABF9\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06\uFB13-\uFB17\uFB1D-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE00-\uFE0F\uFE20-\uFE2F\uFE33\uFE34\uFE4D-\uFE4F\uFE70-\uFE74\uFE76-\uFEFC\uFF10-\uFF19\uFF21-\uFF3A\uFF3F\uFF41-\uFF5A\uFF66-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF\uFFD2-\uFFD7\uFFDA-\uFFDC]|\uD800[\uDC00-\uDC0B\uDC0D-\uDC26\uDC28-\uDC3A\uDC3C\uDC3D\uDC3F-\uDC4D\uDC50-\uDC5D\uDC80-\uDCFA\uDD40-\uDD74\uDDFD\uDE80-\uDE9C\uDEA0-\uDED0\uDEE0\uDF00-\uDF1F\uDF2D-\uDF4A\uDF50-\uDF7A\uDF80-\uDF9D\uDFA0-\uDFC3\uDFC8-\uDFCF\uDFD1-\uDFD5]|\uD801[\uDC00-\uDC9D\uDCA0-\uDCA9\uDCB0-\uDCD3\uDCD8-\uDCFB\uDD00-\uDD27\uDD30-\uDD63\uDE00-\uDF36\uDF40-\uDF55\uDF60-\uDF67]|\uD802[\uDC00-\uDC05\uDC08\uDC0A-\uDC35\uDC37\uDC38\uDC3C\uDC3F-\uDC55\uDC60-\uDC76\uDC80-\uDC9E\uDCE0-\uDCF2\uDCF4\uDCF5\uDD00-\uDD15\uDD20-\uDD39\uDD80-\uDDB7\uDDBE\uDDBF\uDE00-\uDE03\uDE05\uDE06\uDE0C-\uDE13\uDE15-\uDE17\uDE19-\uDE33\uDE38-\uDE3A\uDE3F\uDE60-\uDE7C\uDE80-\uDE9C\uDEC0-\uDEC7\uDEC9-\uDEE6\uDF00-\uDF35\uDF40-\uDF55\uDF60-\uDF72\uDF80-\uDF91]|\uD803[\uDC00-\uDC48\uDC80-\uDCB2\uDCC0-\uDCF2]|\uD804[\uDC00-\uDC46\uDC66-\uDC6F\uDC7F-\uDCBA\uDCD0-\uDCE8\uDCF0-\uDCF9\uDD00-\uDD34\uDD36-\uDD3F\uDD50-\uDD73\uDD76\uDD80-\uDDC4\uDDCA-\uDDCC\uDDD0-\uDDDA\uDDDC\uDE00-\uDE11\uDE13-\uDE37\uDE3E\uDE80-\uDE86\uDE88\uDE8A-\uDE8D\uDE8F-\uDE9D\uDE9F-\uDEA8\uDEB0-\uDEEA\uDEF0-\uDEF9\uDF00-\uDF03\uDF05-\uDF0C\uDF0F\uDF10\uDF13-\uDF28\uDF2A-\uDF30\uDF32\uDF33\uDF35-\uDF39\uDF3C-\uDF44\uDF47\uDF48\uDF4B-\uDF4D\uDF50\uDF57\uDF5D-\uDF63\uDF66-\uDF6C\uDF70-\uDF74]|\uD805[\uDC00-\uDC4A\uDC50-\uDC59\uDC80-\uDCC5\uDCC7\uDCD0-\uDCD9\uDD80-\uDDB5\uDDB8-\uDDC0\uDDD8-\uDDDD\uDE00-\uDE40\uDE44\uDE50-\uDE59\uDE80-\uDEB7\uDEC0-\uDEC9\uDF00-\uDF19\uDF1D-\uDF2B\uDF30-\uDF39]|\uD806[\uDCA0-\uDCE9\uDCFF\uDE00-\uDE3E\uDE47\uDE50-\uDE83\uDE86-\uDE99\uDEC0-\uDEF8]|\uD807[\uDC00-\uDC08\uDC0A-\uDC36\uDC38-\uDC40\uDC50-\uDC59\uDC72-\uDC8F\uDC92-\uDCA7\uDCA9-\uDCB6\uDD00-\uDD06\uDD08\uDD09\uDD0B-\uDD36\uDD3A\uDD3C\uDD3D\uDD3F-\uDD47\uDD50-\uDD59]|\uD808[\uDC00-\uDF99]|\uD809[\uDC00-\uDC6E\uDC80-\uDD43]|[\uD80C\uD81C-\uD820\uD840-\uD868\uD86A-\uD86C\uD86F-\uD872\uD874-\uD879][\uDC00-\uDFFF]|\uD80D[\uDC00-\uDC2E]|\uD811[\uDC00-\uDE46]|\uD81A[\uDC00-\uDE38\uDE40-\uDE5E\uDE60-\uDE69\uDED0-\uDEED\uDEF0-\uDEF4\uDF00-\uDF36\uDF40-\uDF43\uDF50-\uDF59\uDF63-\uDF77\uDF7D-\uDF8F]|\uD81B[\uDF00-\uDF44\uDF50-\uDF7E\uDF8F-\uDF9F\uDFE0\uDFE1]|\uD821[\uDC00-\uDFEC]|\uD822[\uDC00-\uDEF2]|\uD82C[\uDC00-\uDD1E\uDD70-\uDEFB]|\uD82F[\uDC00-\uDC6A\uDC70-\uDC7C\uDC80-\uDC88\uDC90-\uDC99\uDC9D\uDC9E]|\uD834[\uDD65-\uDD69\uDD6D-\uDD72\uDD7B-\uDD82\uDD85-\uDD8B\uDDAA-\uDDAD\uDE42-\uDE44]|\uD835[\uDC00-\uDC54\uDC56-\uDC9C\uDC9E\uDC9F\uDCA2\uDCA5\uDCA6\uDCA9-\uDCAC\uDCAE-\uDCB9\uDCBB\uDCBD-\uDCC3\uDCC5-\uDD05\uDD07-\uDD0A\uDD0D-\uDD14\uDD16-\uDD1C\uDD1E-\uDD39\uDD3B-\uDD3E\uDD40-\uDD44\uDD46\uDD4A-\uDD50\uDD52-\uDEA5\uDEA8-\uDEC0\uDEC2-\uDEDA\uDEDC-\uDEFA\uDEFC-\uDF14\uDF16-\uDF34\uDF36-\uDF4E\uDF50-\uDF6E\uDF70-\uDF88\uDF8A-\uDFA8\uDFAA-\uDFC2\uDFC4-\uDFCB\uDFCE-\uDFFF]|\uD836[\uDE00-\uDE36\uDE3B-\uDE6C\uDE75\uDE84\uDE9B-\uDE9F\uDEA1-\uDEAF]|\uD838[\uDC00-\uDC06\uDC08-\uDC18\uDC1B-\uDC21\uDC23\uDC24\uDC26-\uDC2A]|\uD83A[\uDC00-\uDCC4\uDCD0-\uDCD6\uDD00-\uDD4A\uDD50-\uDD59]|\uD83B[\uDE00-\uDE03\uDE05-\uDE1F\uDE21\uDE22\uDE24\uDE27\uDE29-\uDE32\uDE34-\uDE37\uDE39\uDE3B\uDE42\uDE47\uDE49\uDE4B\uDE4D-\uDE4F\uDE51\uDE52\uDE54\uDE57\uDE59\uDE5B\uDE5D\uDE5F\uDE61\uDE62\uDE64\uDE67-\uDE6A\uDE6C-\uDE72\uDE74-\uDE77\uDE79-\uDE7C\uDE7E\uDE80-\uDE89\uDE8B-\uDE9B\uDEA1-\uDEA3\uDEA5-\uDEA9\uDEAB-\uDEBB]|\uD869[\uDC00-\uDED6\uDF00-\uDFFF]|\uD86D[\uDC00-\uDF34\uDF40-\uDFFF]|\uD86E[\uDC00-\uDC1D\uDC20-\uDFFF]|\uD873[\uDC00-\uDEA1\uDEB0-\uDFFF]|\uD87A[\uDC00-\uDFE0]|\uD87E[\uDC00-\uDE1D]|\uDB40[\uDD00-\uDDEF]/;
var unicode = {
  Space_Separator,
  ID_Start,
  ID_Continue
};
var util = {
  isSpaceSeparator(c2) {
    return typeof c2 === "string" && unicode.Space_Separator.test(c2);
  },
  isIdStartChar(c2) {
    return typeof c2 === "string" && (c2 >= "a" && c2 <= "z" || c2 >= "A" && c2 <= "Z" || c2 === "$" || c2 === "_" || unicode.ID_Start.test(c2));
  },
  isIdContinueChar(c2) {
    return typeof c2 === "string" && (c2 >= "a" && c2 <= "z" || c2 >= "A" && c2 <= "Z" || c2 >= "0" && c2 <= "9" || c2 === "$" || c2 === "_" || c2 === "‌" || c2 === "‍" || unicode.ID_Continue.test(c2));
  },
  isDigit(c2) {
    return typeof c2 === "string" && /[0-9]/.test(c2);
  },
  isHexDigit(c2) {
    return typeof c2 === "string" && /[0-9A-Fa-f]/.test(c2);
  }
};
let source;
let parseState;
let stack;
let pos;
let line;
let column;
let token;
let key;
let root;
var parse = function parse2(text, reviver) {
  source = String(text);
  parseState = "start";
  stack = [];
  pos = 0;
  line = 1;
  column = 0;
  token = void 0;
  key = void 0;
  root = void 0;
  do {
    token = lex();
    parseStates[parseState]();
  } while (token.type !== "eof");
  if (typeof reviver === "function") {
    return internalize({ "": root }, "", reviver);
  }
  return root;
};
function internalize(holder, name, reviver) {
  const value = holder[name];
  if (value != null && typeof value === "object") {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const key2 = String(i);
        const replacement = internalize(value, key2, reviver);
        if (replacement === void 0) {
          delete value[key2];
        } else {
          Object.defineProperty(value, key2, {
            value: replacement,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
    } else {
      for (const key2 in value) {
        const replacement = internalize(value, key2, reviver);
        if (replacement === void 0) {
          delete value[key2];
        } else {
          Object.defineProperty(value, key2, {
            value: replacement,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
    }
  }
  return reviver.call(holder, name, value);
}
let lexState;
let buffer;
let doubleQuote;
let sign;
let c;
function lex() {
  lexState = "default";
  buffer = "";
  doubleQuote = false;
  sign = 1;
  for (; ; ) {
    c = peek();
    const token2 = lexStates[lexState]();
    if (token2) {
      return token2;
    }
  }
}
function peek() {
  if (source[pos]) {
    return String.fromCodePoint(source.codePointAt(pos));
  }
}
function read() {
  const c2 = peek();
  if (c2 === "\n") {
    line++;
    column = 0;
  } else if (c2) {
    column += c2.length;
  } else {
    column++;
  }
  if (c2) {
    pos += c2.length;
  }
  return c2;
}
const lexStates = {
  default() {
    switch (c) {
      case "	":
      case "\v":
      case "\f":
      case " ":
      case " ":
      case "\uFEFF":
      case "\n":
      case "\r":
      case "\u2028":
      case "\u2029":
        read();
        return;
      case "/":
        read();
        lexState = "comment";
        return;
      case void 0:
        read();
        return newToken("eof");
    }
    if (util.isSpaceSeparator(c)) {
      read();
      return;
    }
    return lexStates[parseState]();
  },
  comment() {
    switch (c) {
      case "*":
        read();
        lexState = "multiLineComment";
        return;
      case "/":
        read();
        lexState = "singleLineComment";
        return;
    }
    throw invalidChar(read());
  },
  multiLineComment() {
    switch (c) {
      case "*":
        read();
        lexState = "multiLineCommentAsterisk";
        return;
      case void 0:
        throw invalidChar(read());
    }
    read();
  },
  multiLineCommentAsterisk() {
    switch (c) {
      case "*":
        read();
        return;
      case "/":
        read();
        lexState = "default";
        return;
      case void 0:
        throw invalidChar(read());
    }
    read();
    lexState = "multiLineComment";
  },
  singleLineComment() {
    switch (c) {
      case "\n":
      case "\r":
      case "\u2028":
      case "\u2029":
        read();
        lexState = "default";
        return;
      case void 0:
        read();
        return newToken("eof");
    }
    read();
  },
  value() {
    switch (c) {
      case "{":
      case "[":
        return newToken("punctuator", read());
      case "n":
        read();
        literal("ull");
        return newToken("null", null);
      case "t":
        read();
        literal("rue");
        return newToken("boolean", true);
      case "f":
        read();
        literal("alse");
        return newToken("boolean", false);
      case "-":
      case "+":
        if (read() === "-") {
          sign = -1;
        }
        lexState = "sign";
        return;
      case ".":
        buffer = read();
        lexState = "decimalPointLeading";
        return;
      case "0":
        buffer = read();
        lexState = "zero";
        return;
      case "1":
      case "2":
      case "3":
      case "4":
      case "5":
      case "6":
      case "7":
      case "8":
      case "9":
        buffer = read();
        lexState = "decimalInteger";
        return;
      case "I":
        read();
        literal("nfinity");
        return newToken("numeric", Infinity);
      case "N":
        read();
        literal("aN");
        return newToken("numeric", NaN);
      case '"':
      case "'":
        doubleQuote = read() === '"';
        buffer = "";
        lexState = "string";
        return;
    }
    throw invalidChar(read());
  },
  identifierNameStartEscape() {
    if (c !== "u") {
      throw invalidChar(read());
    }
    read();
    const u = unicodeEscape();
    switch (u) {
      case "$":
      case "_":
        break;
      default:
        if (!util.isIdStartChar(u)) {
          throw invalidIdentifier();
        }
        break;
    }
    buffer += u;
    lexState = "identifierName";
  },
  identifierName() {
    switch (c) {
      case "$":
      case "_":
      case "‌":
      case "‍":
        buffer += read();
        return;
      case "\\":
        read();
        lexState = "identifierNameEscape";
        return;
    }
    if (util.isIdContinueChar(c)) {
      buffer += read();
      return;
    }
    return newToken("identifier", buffer);
  },
  identifierNameEscape() {
    if (c !== "u") {
      throw invalidChar(read());
    }
    read();
    const u = unicodeEscape();
    switch (u) {
      case "$":
      case "_":
      case "‌":
      case "‍":
        break;
      default:
        if (!util.isIdContinueChar(u)) {
          throw invalidIdentifier();
        }
        break;
    }
    buffer += u;
    lexState = "identifierName";
  },
  sign() {
    switch (c) {
      case ".":
        buffer = read();
        lexState = "decimalPointLeading";
        return;
      case "0":
        buffer = read();
        lexState = "zero";
        return;
      case "1":
      case "2":
      case "3":
      case "4":
      case "5":
      case "6":
      case "7":
      case "8":
      case "9":
        buffer = read();
        lexState = "decimalInteger";
        return;
      case "I":
        read();
        literal("nfinity");
        return newToken("numeric", sign * Infinity);
      case "N":
        read();
        literal("aN");
        return newToken("numeric", NaN);
    }
    throw invalidChar(read());
  },
  zero() {
    switch (c) {
      case ".":
        buffer += read();
        lexState = "decimalPoint";
        return;
      case "e":
      case "E":
        buffer += read();
        lexState = "decimalExponent";
        return;
      case "x":
      case "X":
        buffer += read();
        lexState = "hexadecimal";
        return;
    }
    return newToken("numeric", sign * 0);
  },
  decimalInteger() {
    switch (c) {
      case ".":
        buffer += read();
        lexState = "decimalPoint";
        return;
      case "e":
      case "E":
        buffer += read();
        lexState = "decimalExponent";
        return;
    }
    if (util.isDigit(c)) {
      buffer += read();
      return;
    }
    return newToken("numeric", sign * Number(buffer));
  },
  decimalPointLeading() {
    if (util.isDigit(c)) {
      buffer += read();
      lexState = "decimalFraction";
      return;
    }
    throw invalidChar(read());
  },
  decimalPoint() {
    switch (c) {
      case "e":
      case "E":
        buffer += read();
        lexState = "decimalExponent";
        return;
    }
    if (util.isDigit(c)) {
      buffer += read();
      lexState = "decimalFraction";
      return;
    }
    return newToken("numeric", sign * Number(buffer));
  },
  decimalFraction() {
    switch (c) {
      case "e":
      case "E":
        buffer += read();
        lexState = "decimalExponent";
        return;
    }
    if (util.isDigit(c)) {
      buffer += read();
      return;
    }
    return newToken("numeric", sign * Number(buffer));
  },
  decimalExponent() {
    switch (c) {
      case "+":
      case "-":
        buffer += read();
        lexState = "decimalExponentSign";
        return;
    }
    if (util.isDigit(c)) {
      buffer += read();
      lexState = "decimalExponentInteger";
      return;
    }
    throw invalidChar(read());
  },
  decimalExponentSign() {
    if (util.isDigit(c)) {
      buffer += read();
      lexState = "decimalExponentInteger";
      return;
    }
    throw invalidChar(read());
  },
  decimalExponentInteger() {
    if (util.isDigit(c)) {
      buffer += read();
      return;
    }
    return newToken("numeric", sign * Number(buffer));
  },
  hexadecimal() {
    if (util.isHexDigit(c)) {
      buffer += read();
      lexState = "hexadecimalInteger";
      return;
    }
    throw invalidChar(read());
  },
  hexadecimalInteger() {
    if (util.isHexDigit(c)) {
      buffer += read();
      return;
    }
    return newToken("numeric", sign * Number(buffer));
  },
  string() {
    switch (c) {
      case "\\":
        read();
        buffer += escape();
        return;
      case '"':
        if (doubleQuote) {
          read();
          return newToken("string", buffer);
        }
        buffer += read();
        return;
      case "'":
        if (!doubleQuote) {
          read();
          return newToken("string", buffer);
        }
        buffer += read();
        return;
      case "\n":
      case "\r":
        throw invalidChar(read());
      case "\u2028":
      case "\u2029":
        separatorChar(c);
        break;
      case void 0:
        throw invalidChar(read());
    }
    buffer += read();
  },
  start() {
    switch (c) {
      case "{":
      case "[":
        return newToken("punctuator", read());
    }
    lexState = "value";
  },
  beforePropertyName() {
    switch (c) {
      case "$":
      case "_":
        buffer = read();
        lexState = "identifierName";
        return;
      case "\\":
        read();
        lexState = "identifierNameStartEscape";
        return;
      case "}":
        return newToken("punctuator", read());
      case '"':
      case "'":
        doubleQuote = read() === '"';
        lexState = "string";
        return;
    }
    if (util.isIdStartChar(c)) {
      buffer += read();
      lexState = "identifierName";
      return;
    }
    throw invalidChar(read());
  },
  afterPropertyName() {
    if (c === ":") {
      return newToken("punctuator", read());
    }
    throw invalidChar(read());
  },
  beforePropertyValue() {
    lexState = "value";
  },
  afterPropertyValue() {
    switch (c) {
      case ",":
      case "}":
        return newToken("punctuator", read());
    }
    throw invalidChar(read());
  },
  beforeArrayValue() {
    if (c === "]") {
      return newToken("punctuator", read());
    }
    lexState = "value";
  },
  afterArrayValue() {
    switch (c) {
      case ",":
      case "]":
        return newToken("punctuator", read());
    }
    throw invalidChar(read());
  },
  end() {
    throw invalidChar(read());
  }
};
function newToken(type, value) {
  return {
    type,
    value,
    line,
    column
  };
}
function literal(s) {
  for (const c2 of s) {
    const p = peek();
    if (p !== c2) {
      throw invalidChar(read());
    }
    read();
  }
}
function escape() {
  const c2 = peek();
  switch (c2) {
    case "b":
      read();
      return "\b";
    case "f":
      read();
      return "\f";
    case "n":
      read();
      return "\n";
    case "r":
      read();
      return "\r";
    case "t":
      read();
      return "	";
    case "v":
      read();
      return "\v";
    case "0":
      read();
      if (util.isDigit(peek())) {
        throw invalidChar(read());
      }
      return "\0";
    case "x":
      read();
      return hexEscape();
    case "u":
      read();
      return unicodeEscape();
    case "\n":
    case "\u2028":
    case "\u2029":
      read();
      return "";
    case "\r":
      read();
      if (peek() === "\n") {
        read();
      }
      return "";
    case "1":
    case "2":
    case "3":
    case "4":
    case "5":
    case "6":
    case "7":
    case "8":
    case "9":
      throw invalidChar(read());
    case void 0:
      throw invalidChar(read());
  }
  return read();
}
function hexEscape() {
  let buffer2 = "";
  let c2 = peek();
  if (!util.isHexDigit(c2)) {
    throw invalidChar(read());
  }
  buffer2 += read();
  c2 = peek();
  if (!util.isHexDigit(c2)) {
    throw invalidChar(read());
  }
  buffer2 += read();
  return String.fromCodePoint(parseInt(buffer2, 16));
}
function unicodeEscape() {
  let buffer2 = "";
  let count2 = 4;
  while (count2-- > 0) {
    const c2 = peek();
    if (!util.isHexDigit(c2)) {
      throw invalidChar(read());
    }
    buffer2 += read();
  }
  return String.fromCodePoint(parseInt(buffer2, 16));
}
const parseStates = {
  start() {
    if (token.type === "eof") {
      throw invalidEOF();
    }
    push();
  },
  beforePropertyName() {
    switch (token.type) {
      case "identifier":
      case "string":
        key = token.value;
        parseState = "afterPropertyName";
        return;
      case "punctuator":
        pop();
        return;
      case "eof":
        throw invalidEOF();
    }
  },
  afterPropertyName() {
    if (token.type === "eof") {
      throw invalidEOF();
    }
    parseState = "beforePropertyValue";
  },
  beforePropertyValue() {
    if (token.type === "eof") {
      throw invalidEOF();
    }
    push();
  },
  beforeArrayValue() {
    if (token.type === "eof") {
      throw invalidEOF();
    }
    if (token.type === "punctuator" && token.value === "]") {
      pop();
      return;
    }
    push();
  },
  afterPropertyValue() {
    if (token.type === "eof") {
      throw invalidEOF();
    }
    switch (token.value) {
      case ",":
        parseState = "beforePropertyName";
        return;
      case "}":
        pop();
    }
  },
  afterArrayValue() {
    if (token.type === "eof") {
      throw invalidEOF();
    }
    switch (token.value) {
      case ",":
        parseState = "beforeArrayValue";
        return;
      case "]":
        pop();
    }
  },
  end() {
  }
};
function push() {
  let value;
  switch (token.type) {
    case "punctuator":
      switch (token.value) {
        case "{":
          value = {};
          break;
        case "[":
          value = [];
          break;
      }
      break;
    case "null":
    case "boolean":
    case "numeric":
    case "string":
      value = token.value;
      break;
  }
  if (root === void 0) {
    root = value;
  } else {
    const parent = stack[stack.length - 1];
    if (Array.isArray(parent)) {
      parent.push(value);
    } else {
      Object.defineProperty(parent, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }
  if (value !== null && typeof value === "object") {
    stack.push(value);
    if (Array.isArray(value)) {
      parseState = "beforeArrayValue";
    } else {
      parseState = "beforePropertyName";
    }
  } else {
    const current = stack[stack.length - 1];
    if (current == null) {
      parseState = "end";
    } else if (Array.isArray(current)) {
      parseState = "afterArrayValue";
    } else {
      parseState = "afterPropertyValue";
    }
  }
}
function pop() {
  stack.pop();
  const current = stack[stack.length - 1];
  if (current == null) {
    parseState = "end";
  } else if (Array.isArray(current)) {
    parseState = "afterArrayValue";
  } else {
    parseState = "afterPropertyValue";
  }
}
function invalidChar(c2) {
  if (c2 === void 0) {
    return syntaxError(`JSON5: invalid end of input at ${line}:${column}`);
  }
  return syntaxError(`JSON5: invalid character '${formatChar(c2)}' at ${line}:${column}`);
}
function invalidEOF() {
  return syntaxError(`JSON5: invalid end of input at ${line}:${column}`);
}
function invalidIdentifier() {
  column -= 5;
  return syntaxError(`JSON5: invalid identifier character at ${line}:${column}`);
}
function separatorChar(c2) {
  console.warn(`JSON5: '${formatChar(c2)}' in strings is not valid ECMAScript; consider escaping`);
}
function formatChar(c2) {
  const replacements = {
    "'": "\\'",
    '"': '\\"',
    "\\": "\\\\",
    "\b": "\\b",
    "\f": "\\f",
    "\n": "\\n",
    "\r": "\\r",
    "	": "\\t",
    "\v": "\\v",
    "\0": "\\0",
    "\u2028": "\\u2028",
    "\u2029": "\\u2029"
  };
  if (replacements[c2]) {
    return replacements[c2];
  }
  if (c2 < " ") {
    const hexString = c2.charCodeAt(0).toString(16);
    return "\\x" + ("00" + hexString).substring(hexString.length);
  }
  return c2;
}
function syntaxError(message) {
  const err = new SyntaxError(message);
  err.lineNumber = line;
  err.columnNumber = column;
  return err;
}
var stringify = function stringify2(value, replacer, space) {
  const stack2 = [];
  let indent = "";
  let propertyList;
  let replacerFunc;
  let gap = "";
  let quote;
  if (replacer != null && typeof replacer === "object" && !Array.isArray(replacer)) {
    space = replacer.space;
    quote = replacer.quote;
    replacer = replacer.replacer;
  }
  if (typeof replacer === "function") {
    replacerFunc = replacer;
  } else if (Array.isArray(replacer)) {
    propertyList = [];
    for (const v of replacer) {
      let item;
      if (typeof v === "string") {
        item = v;
      } else if (typeof v === "number" || v instanceof String || v instanceof Number) {
        item = String(v);
      }
      if (item !== void 0 && propertyList.indexOf(item) < 0) {
        propertyList.push(item);
      }
    }
  }
  if (space instanceof Number) {
    space = Number(space);
  } else if (space instanceof String) {
    space = String(space);
  }
  if (typeof space === "number") {
    if (space > 0) {
      space = Math.min(10, Math.floor(space));
      gap = "          ".substr(0, space);
    }
  } else if (typeof space === "string") {
    gap = space.substr(0, 10);
  }
  return serializeProperty("", { "": value });
  function serializeProperty(key2, holder) {
    let value2 = holder[key2];
    if (value2 != null) {
      if (typeof value2.toJSON5 === "function") {
        value2 = value2.toJSON5(key2);
      } else if (typeof value2.toJSON === "function") {
        value2 = value2.toJSON(key2);
      }
    }
    if (replacerFunc) {
      value2 = replacerFunc.call(holder, key2, value2);
    }
    if (value2 instanceof Number) {
      value2 = Number(value2);
    } else if (value2 instanceof String) {
      value2 = String(value2);
    } else if (value2 instanceof Boolean) {
      value2 = value2.valueOf();
    }
    switch (value2) {
      case null:
        return "null";
      case true:
        return "true";
      case false:
        return "false";
    }
    if (typeof value2 === "string") {
      return quoteString(value2);
    }
    if (typeof value2 === "number") {
      return String(value2);
    }
    if (typeof value2 === "object") {
      return Array.isArray(value2) ? serializeArray(value2) : serializeObject(value2);
    }
    return void 0;
  }
  function quoteString(value2) {
    const quotes = {
      "'": 0.1,
      '"': 0.2
    };
    const replacements = {
      "'": "\\'",
      '"': '\\"',
      "\\": "\\\\",
      "\b": "\\b",
      "\f": "\\f",
      "\n": "\\n",
      "\r": "\\r",
      "	": "\\t",
      "\v": "\\v",
      "\0": "\\0",
      "\u2028": "\\u2028",
      "\u2029": "\\u2029"
    };
    let product = "";
    for (let i = 0; i < value2.length; i++) {
      const c2 = value2[i];
      switch (c2) {
        case "'":
        case '"':
          quotes[c2]++;
          product += c2;
          continue;
        case "\0":
          if (util.isDigit(value2[i + 1])) {
            product += "\\x00";
            continue;
          }
      }
      if (replacements[c2]) {
        product += replacements[c2];
        continue;
      }
      if (c2 < " ") {
        let hexString = c2.charCodeAt(0).toString(16);
        product += "\\x" + ("00" + hexString).substring(hexString.length);
        continue;
      }
      product += c2;
    }
    const quoteChar = quote || Object.keys(quotes).reduce((a, b) => quotes[a] < quotes[b] ? a : b);
    product = product.replace(new RegExp(quoteChar, "g"), replacements[quoteChar]);
    return quoteChar + product + quoteChar;
  }
  function serializeObject(value2) {
    if (stack2.indexOf(value2) >= 0) {
      throw TypeError("Converting circular structure to JSON5");
    }
    stack2.push(value2);
    let stepback = indent;
    indent = indent + gap;
    let keys = propertyList || Object.keys(value2);
    let partial = [];
    for (const key2 of keys) {
      const propertyString = serializeProperty(key2, value2);
      if (propertyString !== void 0) {
        let member = serializeKey(key2) + ":";
        if (gap !== "") {
          member += " ";
        }
        member += propertyString;
        partial.push(member);
      }
    }
    let final;
    if (partial.length === 0) {
      final = "{}";
    } else {
      let properties;
      if (gap === "") {
        properties = partial.join(",");
        final = "{" + properties + "}";
      } else {
        let separator = ",\n" + indent;
        properties = partial.join(separator);
        final = "{\n" + indent + properties + ",\n" + stepback + "}";
      }
    }
    stack2.pop();
    indent = stepback;
    return final;
  }
  function serializeKey(key2) {
    if (key2.length === 0) {
      return quoteString(key2);
    }
    const firstChar = String.fromCodePoint(key2.codePointAt(0));
    if (!util.isIdStartChar(firstChar)) {
      return quoteString(key2);
    }
    for (let i = firstChar.length; i < key2.length; i++) {
      if (!util.isIdContinueChar(String.fromCodePoint(key2.codePointAt(i)))) {
        return quoteString(key2);
      }
    }
    return key2;
  }
  function serializeArray(value2) {
    if (stack2.indexOf(value2) >= 0) {
      throw TypeError("Converting circular structure to JSON5");
    }
    stack2.push(value2);
    let stepback = indent;
    indent = indent + gap;
    let partial = [];
    for (let i = 0; i < value2.length; i++) {
      const propertyString = serializeProperty(String(i), value2);
      partial.push(propertyString !== void 0 ? propertyString : "null");
    }
    let final;
    if (partial.length === 0) {
      final = "[]";
    } else {
      if (gap === "") {
        let properties = partial.join(",");
        final = "[" + properties + "]";
      } else {
        let separator = ",\n" + indent;
        let properties = partial.join(separator);
        final = "[\n" + indent + properties + ",\n" + stepback + "]";
      }
    }
    stack2.pop();
    indent = stepback;
    return final;
  }
};
const JSON5 = {
  parse,
  stringify
};
var lib = JSON5;
const origin = "https://api.foo";
const hosts = /* @__PURE__ */ new Set(["api.foo", "cf.api.foo", "dc.api.foo"]);
function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function envValue(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name) => process.env[name] ?? "").trim();
}
async function settingKey(value, directory) {
  const ref = value.match(/^\{file:([^}]+)\}$/);
  if (ref) {
    const file = ref[1].startsWith("~/") ? node_path.join(node_os.homedir(), ref[1].slice(2)) : node_path.resolve(directory, ref[1]);
    value = (await promises.readFile(file, "utf8")).trim();
  }
  return /^sk-[\w.-]+$/.test(value) ? value : void 0;
}
async function resolveProvider(requested) {
  const base = process.env.XDG_CONFIG_HOME || node_path.join(node_os.homedir(), ".config");
  const directory = process.env.OPENCODE_CONFIG_DIR || node_path.join(base, "opencode");
  const files = process.env.OPENCODE_CONFIG ? [process.env.OPENCODE_CONFIG] : [node_path.join(directory, "opencode.json"), node_path.join(directory, "opencode.jsonc")];
  const settings = /* @__PURE__ */ new Map();
  let defaultProvider = "";
  for (const file of files) {
    let config;
    try {
      config = lib.parse(await promises.readFile(file, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw new Error("OpenCode config unavailable");
    }
    if (!object(config)) continue;
    if (typeof config.model === "string") defaultProvider = envValue(config.model).split("/")[0];
    for (const entries of [config.provider, config.providers]) {
      if (!object(entries)) continue;
      for (const [name, entry2] of Object.entries(entries)) {
        if (!object(entry2)) continue;
        const item = settings.get(name) ?? { url: "", key: "", directory: node_path.dirname(file) };
        for (const options of [entry2.options, entry2.settings]) {
          if (!object(options)) continue;
          if ("baseURL" in options) item.url = envValue(options.baseURL);
          if ("apiKey" in options) {
            item.key = envValue(options.apiKey);
            item.directory = node_path.dirname(file);
          }
        }
        settings.set(name, item);
      }
    }
  }
  const providers = /* @__PURE__ */ new Set();
  for (const [name, item] of settings) {
    if (!URL.canParse(item.url)) continue;
    const url = new URL(item.url);
    if (url.protocol === "https:" && hosts.has(url.hostname) && !url.port && !url.username && !url.password) {
      providers.add(name);
    }
  }
  const only = providers.size === 1 ? Array.from(providers)[0] : "";
  const provider = requested || defaultProvider || only;
  const selected = providers.has(provider) ? settings.get(provider) : void 0;
  const key2 = selected ? await settingKey(selected.key, selected.directory) : void 0;
  return { provider, key: key2, providers };
}
class ApiError extends Error {
  status;
  retryAfter;
  constructor(status, retryAfter = 0) {
    super("api.foo billing request failed");
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
function retryDelay(value) {
  if (!value) return 0;
  const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1e3 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}
async function get(path, headers = {}) {
  const signal = AbortSignal.timeout(8e3);
  try {
    const response = await fetch(origin + path, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      redirect: "error",
      signal
    });
    if (!response.ok) throw new ApiError(response.status, retryDelay(response.headers.get("Retry-After")));
    const payload = await response.json();
    if (!object(payload)) throw new ApiError(502);
    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal.aborted || error?.name === "TimeoutError") throw new ApiError(408);
    throw new ApiError(error instanceof SyntaxError ? 502 : 0);
  }
}
function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}
function count(value) {
  return finite(value) && Number.isSafeInteger(value) && value >= 0;
}
let rate;
let rateRequest;
async function cnyPerQuota() {
  if (rate && rate.until > Date.now()) return rate.value;
  if (!rateRequest) {
    rateRequest = get("/api/status").then((payload) => {
      const data = payload.data;
      if (payload.success !== true || !object(data) || data.quota_display_type !== "CNY" || !finite(data.quota_per_unit) || data.quota_per_unit <= 0 || !finite(data.usd_exchange_rate) || data.usd_exchange_rate <= 0) throw new ApiError(502);
      const value = data.usd_exchange_rate / data.quota_per_unit;
      if (!finite(value) || value <= 0) throw new ApiError(502);
      rate = { value, until: Date.now() + 36e5 };
      return value;
    }).finally(() => {
      rateRequest = void 0;
    });
  }
  return rateRequest;
}
async function readKeyUsage(key2) {
  const [usage, ratio] = await Promise.all([
    get("/api/usage/token/", { Authorization: "Bearer " + key2 }),
    cnyPerQuota()
  ]);
  const data = usage.data;
  if (usage.code !== true || !object(data) || !count(data.total_used)) throw new ApiError(502);
  const account = data.user_quota;
  const limited = data.unlimited_quota === false;
  return {
    spent: data.total_used * ratio,
    remaining: limited && finite(data.total_available) ? Math.max(0, data.total_available * ratio) : null,
    limit: limited && count(data.total_granted) ? data.total_granted * ratio : null,
    wallet: object(account) && finite(account.total_available) ? {
      balance: account.total_available * ratio,
      spent: count(account.total_used) ? account.total_used * ratio : null
    } : null
  };
}
function decodeLog(row, ratio) {
  if (typeof row.model_name !== "string" || !row.model_name || !count(row.created_at) || !count(row.prompt_tokens) || !count(row.completion_tokens) || !count(row.quota)) return;
  let other = row.other || {};
  if (typeof other === "string") {
    try {
      other = JSON.parse(other);
    } catch {
      return;
    }
  }
  if (!object(other)) return;
  const read2 = other.cache_tokens ?? other.cache_read_input_tokens ?? 0;
  const short = other.cache_creation_tokens_5m ?? 0;
  const long = other.cache_creation_tokens_1h ?? 0;
  if (!count(short) || !count(long)) return;
  const write = other.cache_creation_tokens ?? other.cache_write_tokens ?? short + long;
  if (!count(read2) || !count(write)) return;
  const identity = typeof row.request_id === "string" && row.request_id.trim() ? ["request", row.request_id] : [
    "charge",
    row.token_id,
    row.created_at,
    row.model_name,
    row.prompt_tokens,
    row.completion_tokens,
    read2,
    write,
    row.quota,
    row.use_time
  ];
  const digest = node_crypto.createHash("sha256").update(JSON.stringify(identity)).digest("hex");
  return {
    id: "api.foo:v2:" + digest,
    model: row.model_name,
    time: row.created_at * 1e3,
    input: row.prompt_tokens,
    output: row.completion_tokens,
    read: read2,
    write,
    cny: row.quota * ratio
  };
}
async function readLogs(key2) {
  const [bill, ratio] = await Promise.all([
    get("/api/log/token", { Authorization: "Bearer " + key2 }),
    cnyPerQuota()
  ]);
  const rows = object(bill.data) ? bill.data.items : bill.data;
  if (bill.success !== true || !Array.isArray(rows)) throw new ApiError(502);
  const logs = /* @__PURE__ */ new Map();
  const ambiguous = /* @__PURE__ */ new Set();
  let owner, token2;
  let charges = 0;
  for (const row of rows) {
    if (!object(row) || row.type !== 2) continue;
    if (owner != null && row.user_id != null && row.user_id !== owner) throw new ApiError(502);
    if (token2 != null && row.token_id != null && row.token_id !== token2) throw new ApiError(502);
    owner ??= row.user_id;
    token2 ??= row.token_id;
    charges++;
    const log = decodeLog(row, ratio);
    if (!log) continue;
    const previous = logs.get(log.id);
    if (previous && (!row.request_id || JSON.stringify(log) !== JSON.stringify(previous))) {
      ambiguous.add(log.id);
    } else {
      logs.set(log.id, log);
    }
  }
  if (charges && !logs.size) throw new ApiError(502);
  for (const id of ambiguous) logs.delete(id);
  return Array.from(logs.values());
}
async function readWallet(user, token2) {
  const [profile, ratio] = await Promise.all([
    get("/api/user/self", { Authorization: "Bearer " + token2, "New-Api-User": user }),
    cnyPerQuota()
  ]);
  const data = profile.data;
  if (profile.success === false || object(data) && String(data.id) !== user) throw new ApiError(401);
  if (profile.success !== true || !object(data) || !finite(data.quota)) throw new ApiError(502);
  return {
    balance: data.quota * ratio,
    spent: count(data.used_quota) ? data.used_quota * ratio : null
  };
}
class Source {
  value;
  at = null;
  retry = 0;
  error = "none";
  pending;
  next = 0;
  lastTry = 0;
  failures = 0;
  constructor(saved, retry = 0, freshFor = 0) {
    this.value = saved?.value;
    this.at = saved?.at ?? null;
    if (saved && saved.at <= Date.now()) {
      this.next = saved.at + freshFor;
      this.lastTry = saved.at;
    }
    this.retry = retry;
    if (retry > Date.now()) this.error = "limit";
  }
  state() {
    return { at: this.at, retry: this.retry || null, busy: !!this.pending, error: this.error };
  }
  // Each source has its own cooldown. Overlapping windows share one in-flight read.
  refresh(options) {
    const now = Date.now();
    if (this.pending || now < this.retry || now - this.lastTry < 15e3) return this.pending;
    const recent = this.error === "none" && this.at !== null && (options.latestCall ?? 0) > this.at && (options.latestCall ?? 0) <= now && now - this.at >= 3e4;
    if (!options.force && now < this.next && !recent) return;
    this.lastTry = now;
    this.pending = Promise.resolve().then(options.read).then((value) => {
      if (!options.active()) return;
      const at = Date.now();
      this.at = at;
      this.next = at + options.interval;
      this.value = value;
      this.error = "none";
      this.retry = 0;
      this.failures = 0;
      try {
        options.commit(value, at);
      } catch {
        this.error = "local";
      }
    }, (cause) => {
      if (!options.active()) return;
      const status = cause?.status;
      this.failures++;
      this.next = Date.now() + Math.min(3e5, 3e4 * 2 ** Math.min(this.failures - 1, 4));
      if (status === 429) {
        this.error = "limit";
        this.retry = Date.now() + Math.max(9e4, cause?.retryAfter || 0);
        this.next = this.retry;
        try {
          options.throttled(this.retry);
        } catch {
        }
      } else {
        this.retry = 0;
        this.error = status === 401 || status === 403 ? "auth" : status === 502 ? "format" : "network";
      }
    }).finally(() => {
      this.pending = void 0;
      if (options.active()) options.changed();
    });
    return this.pending;
  }
}
const sql = node_util.promisify(node_child_process.execFile);
const v2 = `
  SELECT 'v2:' || m.id AS id, s.id AS session, s.project_id AS project, s.directory,
         m.data AS result, m.data AS model, m.time_updated AS recorded,
         m.time_created AS started, m.type = 'compaction' AS compaction
  FROM session_message m JOIN session_v2 s ON s.id = m.session_id
  WHERE m.type IN ('assistant', 'compaction')
    AND json_valid(m.data) AND json_type(m.data, '$.tokens') = 'object'
    AND ((m.type = 'assistant' AND json_type(m.data, '$.time.completed') IN ('integer', 'real'))
      OR (m.type = 'compaction' AND COALESCE(json_extract(m.data, '$.status'), 'completed') = 'completed'))`;
function v1(hasV2) {
  const migrated = hasV2 ? "AND NOT EXISTS (SELECT 1 FROM session_v2 newer WHERE newer.id = s.id)" : "";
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
    )`;
}
function callsQuery(source2) {
  return `WITH recorded AS (${source2})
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
FROM recorded ORDER BY time DESC, id DESC`;
}
async function query(database, source2) {
  const { stdout } = await sql("/usr/bin/sqlite3", [
    "-init",
    "/dev/null",
    "-batch",
    "-readonly",
    "-json",
    "-cmd",
    ".timeout 1500",
    database,
    callsQuery(source2)
  ], { timeout: 6e3, maxBuffer: 32 * 1024 * 1024 });
  const rows = stdout.trim() ? JSON.parse(stdout) : [];
  for (const row of rows) row.compaction = Boolean(row.compaction);
  return rows;
}
async function readSchema(database) {
  try {
    return await query(database, v2 + " UNION ALL " + v1(true));
  } catch (error) {
    const stderr = error.stderr ?? "";
    if (/no such table: (session_v2|session_message)\b/.test(stderr)) return query(database, v1(false));
    if (/no such table: (message|part|session)\b/.test(stderr)) return query(database, v2);
    throw error;
  }
}
async function stamp(path) {
  try {
    const info = await promises.stat(path, { bigint: true });
    return [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}
async function databaseState(file) {
  const [db, wal, journal] = await Promise.all([stamp(file), stamp(file + "-wal"), stamp(file + "-journal")]);
  return { version: JSON.stringify([file, db, wal, journal]), closed: !!db && !wal && !journal };
}
let cache;
async function readCalls(database) {
  const file = node_path.resolve(database);
  const before = await databaseState(file);
  if (cache?.version === before.version) return cache.rows;
  let rows;
  try {
    rows = await readSchema(file);
  } catch (error) {
    const stderr = error.stderr ?? "";
    if (!before.closed || !stderr.includes("unable to open database file")) throw error;
    if ((await databaseState(file)).version !== before.version) throw error;
    rows = await readSchema(node_url.pathToFileURL(file).href + "?immutable=1");
    if ((await databaseState(file)).version !== before.version) return readSchema(file);
  }
  if ((await databaseState(file)).version === before.version) cache = { version: before.version, rows };
  return rows;
}
function signature(item) {
  return JSON.stringify([item.model, item.input, item.output, item.read, item.write]);
}
function uniqueLogs(logs) {
  const entries = /* @__PURE__ */ new Map();
  for (const log of logs) {
    if (!log.id || !log.model || !Number.isFinite(log.time) || !Number.isFinite(log.cny)) continue;
    if (![log.input, log.output, log.read, log.write].every((n) => Number.isSafeInteger(n) && n >= 0)) continue;
    const first = entries.get(log.id);
    if (first === void 0) entries.set(log.id, log);
    else if (first && (first.cny !== log.cny || first.time !== log.time || signature(first) !== signature(log))) {
      entries.set(log.id, null);
    }
  }
  return entries.values();
}
const legacyID = /^api\.foo:\d+$/;
function reconcile(calls, logs, previous) {
  if (!logs.length || !calls.length) return previous;
  const known = new Set(Object.values(previous).map((entry2) => entry2.id).filter((id) => !legacyID.test(id)));
  const available = /* @__PURE__ */ new Map();
  for (const log of uniqueLogs(logs)) {
    if (!log || known.has(log.id)) continue;
    const key2 = signature(log);
    const group = available.get(key2) ?? [];
    group.push(log);
    available.set(key2, group);
  }
  if (!available.size) return previous;
  const candidates = /* @__PURE__ */ new Map();
  const claims = /* @__PURE__ */ new Map();
  for (const call of calls) {
    const prior = previous[call.id];
    if (prior && !legacyID.test(prior.id)) continue;
    const matching = available.get(signature(call));
    if (!matching || candidates.has(call.id)) continue;
    const early = call.compaction && call.read + call.write > 0 ? 15 * 6e4 : 12e3;
    const possible = matching.filter((log) => log.time >= call.start - early && log.time <= call.time + 12e3);
    if (!possible.length) continue;
    candidates.set(call.id, possible);
    for (const log of possible) claims.set(log.id, (claims.get(log.id) ?? 0) + 1);
  }
  const confirmed = {};
  for (const [call, choices] of candidates) {
    if (choices.length !== 1 || claims.get(choices[0].id) !== 1) continue;
    const [log] = choices;
    const prior = previous[call];
    if (prior && (legacyID.test(log.id) || Math.abs(prior.cny - log.cny) > 1e-9)) continue;
    confirmed[call] = { id: log.id, cny: log.cny };
  }
  return Object.keys(confirmed).length ? { ...previous, ...confirmed } : previous;
}
function groupCalls(calls, session, root2, projectID) {
  const id = projectID || calls.find((call) => call.session === session)?.project;
  const directory = root2.replace(/\/+$/, "") || (root2 === "/" ? "/" : "");
  const sameProject = [];
  const sameSession = [];
  for (const call of calls) {
    if (call.session === session) {
      sameSession.push(call);
      sameProject.push(call);
      continue;
    }
    if (id && id !== "global" && call.project === id) {
      sameProject.push(call);
      continue;
    }
    if (!directory || directory === "/" || id && call.project !== "global") continue;
    if (call.directory === directory || call.project === "global" && call.directory.startsWith(directory + "/")) {
      sameProject.push(call);
    }
  }
  return { session: sameSession, project: sameProject };
}
function summarize(calls, ledger, apiFoo) {
  const total2 = { cny: 0, usd: 0, ledgerCalls: 0, unknown: 0, calls: calls.length };
  for (const call of calls) {
    const charge = ledger[call.id];
    if (charge && Number.isFinite(charge.cny)) {
      total2.cny += charge.cny;
      total2.ledgerCalls++;
    } else if (Number.isFinite(call.cost) && call.cost > 0 && !apiFoo.has(call.provider)) {
      total2.usd += call.cost;
    } else {
      total2.unknown++;
    }
  }
  total2.cny = Number(total2.cny.toPrecision(14));
  total2.usd = Number(total2.usd.toPrecision(14));
  return total2;
}
function entry(call, ledger, providers) {
  const charge = ledger[call.id];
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
    usd: !charge && !providers.has(call.provider) && call.cost > 0 ? call.cost : null
  };
}
function budgetScope(scope) {
  return scope.projectID && scope.projectID !== "global" ? "project:" + scope.projectID : "path:" + scope.root;
}
function report(calls, scope, ledger, providers, filter, page, now = /* @__PURE__ */ new Date(), day = null, byCost = false) {
  const { project, session } = groupCalls(calls, scope.session, scope.root, scope.projectID);
  const summarizeCalls = (items2) => summarize(items2, ledger, providers);
  const known = (call) => !!ledger[call.id] || !providers.has(call.provider) && call.cost > 0;
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    return { date: date.getTime(), calls: [] };
  });
  for (const call of project) {
    if (call.time < days[0].date || call.time > now.getTime()) continue;
    for (let i = 6; i >= 0; i--) {
      if (call.time < days[i].date) continue;
      days[i].calls.push(call);
      break;
    }
  }
  const daily = days.map((day2) => ({ date: day2.date, total: summarizeCalls(day2.calls) }));
  const last = session.find(known);
  let items = filter === "session" ? session : filter === "unknown" ? project.filter((call) => !known(call)) : project;
  if (day !== null) {
    const end = new Date(day);
    end.setDate(end.getDate() + 1);
    items = items.filter((call) => call.time >= day && call.time < end.getTime() && call.time <= now.getTime());
  }
  if (byCost) {
    items = [...items].sort((a, b) => {
      const ac = ledger[a.id], bc = ledger[b.id];
      if (ac && bc) return bc.cny - ac.cny;
      if (ac || bc) return ac ? -1 : 1;
      return (known(b) ? b.cost : -1) - (known(a) ? a.cost : -1);
    });
  }
  const size = 5;
  const index = Math.min(Math.max(0, Math.trunc(page)), Math.max(0, Math.ceil(items.length / size) - 1));
  return {
    session: summarizeCalls(session),
    project: summarizeCalls(project),
    daily,
    today: daily[6].total,
    latest: last ? entry(last, ledger, providers) : null,
    rows: items.slice(index * size, index * size + size).map((item) => entry(item, ledger, providers)),
    count: items.length,
    page: index
  };
}
const fingerprint = (value) => node_crypto.createHash("sha256").update(value).digest("hex");
const nullable = effect.Schema.NullOr(effect.Schema.Number);
const LedgerSchema = effect.Schema.Record(effect.Schema.String, effect.Schema.Struct({ id: effect.Schema.String, cny: effect.Schema.Number }));
const Credentials = effect.Schema.NullOr(effect.Schema.Struct({
  user: effect.Schema.String,
  encrypted: effect.Schema.String,
  binding: effect.Schema.optional(effect.Schema.String)
}));
const Wallet = effect.Schema.Struct({ balance: effect.Schema.Number, spent: nullable });
const Saved = effect.Schema.Struct({
  usage: effect.Schema.NullOr(effect.Schema.Struct({
    at: effect.Schema.Number,
    value: effect.Schema.Struct({ spent: effect.Schema.Number, remaining: nullable, limit: nullable, wallet: effect.Schema.NullOr(Wallet) })
  })),
  usageRetry: effect.Schema.Number,
  chargesRetry: effect.Schema.Number,
  chargesAt: nullable
});
const OldCache = effect.Schema.NullOr(effect.Schema.Struct({
  fingerprint: effect.Schema.String,
  spent: effect.Schema.Number,
  remaining: nullable,
  limit: nullable,
  at: effect.Schema.Number
}));
const empty = new Source().state();
const refreshInterval = 12e4;
const main = (ctx) => {
  const ledger = ctx.storage.store("billing-entries", { schema: LedgerSchema, initial: {} });
  const credentials = ctx.storage.store("wallet-connection", { schema: Credentials, initial: null });
  const previous = ctx.storage.store("latest-billing", { schema: OldCache, initial: null }).value;
  const oldHold = ctx.storage.store("billing-retry", {
    schema: effect.Schema.NullOr(effect.Schema.Struct({ fingerprint: effect.Schema.String, until: effect.Schema.Number })),
    initial: null
  }).value;
  const budgets = ctx.storage.store("budgets", { schema: effect.Schema.Record(effect.Schema.String, effect.Schema.Number), initial: {} });
  const compact = ctx.storage.store("compact", { schema: effect.Schema.Boolean, initial: false });
  const database = process.env.OPENCODE_DATABASE || node_path.join(process.env.XDG_DATA_HOME || node_path.join(node_os.homedir(), ".local", "share"), "opencode", "opencode.db");
  let disposed = false;
  let walletGeneration = 0;
  let wallet = new Source();
  let callsRequest;
  let savedCalls = [];
  const active = () => !disposed;
  const changed = () => {
    if (!disposed) ipc.emit("updated", true);
  };
  ctx.onCleanup(() => {
    disposed = true;
    walletGeneration++;
  });
  function account(id) {
    const old = previous?.fingerprint === id ? previous : null;
    const hold = oldHold?.fingerprint === id ? oldHold.until : 0;
    const saved = ctx.storage.store("billing-v2-" + id, {
      schema: Saved,
      initial: {
        usage: old ? { at: old.at, value: { spent: old.spent, remaining: old.remaining, limit: old.limit, wallet: null } } : null,
        usageRetry: hold,
        chargesRetry: hold,
        chargesAt: null
      }
    });
    const usage = new Source(saved.value.usage ?? void 0, saved.value.usageRetry, refreshInterval);
    const charges = new Source(void 0, saved.value.chargesRetry);
    charges.at = saved.value.chargesAt;
    function merge(rows, provider, logs = charges.value) {
      const old2 = ledger.value;
      if (!logs) return old2;
      const next = reconcile(rows.filter((call) => call.provider === provider), logs, old2);
      if (next !== old2) ledger.set(next);
      return next;
    }
    function sync(key2, force, provider) {
      const latestCall = savedCalls.find((call) => call.provider === provider)?.time;
      usage.refresh({
        active,
        force,
        changed,
        interval: refreshInterval,
        latestCall,
        read: () => readKeyUsage(key2),
        commit(value, at) {
          saved.set({ ...saved.value, usage: { value, at }, usageRetry: 0 });
        },
        throttled(until) {
          saved.set({ ...saved.value, usageRetry: until });
        }
      });
      charges.refresh({
        active,
        force,
        changed,
        interval: refreshInterval,
        latestCall,
        read: () => readLogs(key2),
        commit(logs, at) {
          merge(savedCalls, provider, logs);
          saved.set({ ...saved.value, chargesAt: at, chargesRetry: 0 });
        },
        throttled(until) {
          saved.set({ ...saved.value, chargesRetry: until });
        }
      });
    }
    return { usage, charges, sync, merge };
  }
  const accounts = /* @__PURE__ */ new Map();
  function localCalls() {
    if (!callsRequest) {
      callsRequest = readCalls(database).then((rows) => {
        savedCalls = rows;
        return rows;
      }).finally(() => {
        callsRequest = void 0;
      });
    }
    return callsRequest;
  }
  function syncWallet(force, provider) {
    const connection = credentials.value;
    if (!connection) return;
    const version = walletGeneration;
    wallet.refresh({
      force,
      changed,
      interval: refreshInterval,
      latestCall: savedCalls.find((call) => call.provider === provider)?.time,
      active: () => active() && version === walletGeneration,
      read: () => readWallet(connection.user, electron.safeStorage.decryptString(Buffer.from(connection.encrypted, "base64"))),
      commit() {
      },
      throttled() {
      }
    });
  }
  const ipc = ctx.provide(Meter, {
    async snapshot({ scope, refresh, filter, page, day, byCost }, caller) {
      const [local, config] = await Promise.allSettled([localCalls(), resolveProvider(scope.provider)]);
      if (disposed || caller.signal.aborted) throw new Error("Closed");
      const calls = local.status === "fulfilled" ? local.value : savedCalls;
      const { provider, key: key2, providers } = config.status === "fulfilled" ? config.value : { provider: scope.provider, key: void 0, providers: /* @__PURE__ */ new Set(["api-foo"]) };
      const id = key2 ? fingerprint(key2) : "";
      let bucket = accounts.get(id);
      if (key2) {
        if (!bucket) {
          bucket = account(id);
          accounts.set(id, bucket);
        }
        bucket.sync(key2, refresh, provider);
      }
      const usage = bucket?.usage.value;
      const accountWallet = usage?.wallet;
      const bound = credentials.value;
      const manual = !!bound && !!key2 && (bound.binding ? bound.binding === id : providers.size === 1 && previous?.fingerprint === id);
      if (manual && !accountWallet && (refresh || !bucket?.usage.pending)) syncWallet(refresh, provider);
      const manualWallet = manual ? wallet.value : void 0;
      const next = bucket?.merge(calls, provider) ?? ledger.value;
      return {
        ...report(calls, scope, next, providers, filter, page, /* @__PURE__ */ new Date(), day, byCost),
        local: local.status === "fulfilled",
        provider,
        enabled: !!key2,
        bound: !!bound,
        wallet: accountWallet?.balance ?? manualWallet?.balance ?? null,
        account: accountWallet ? "key" : manual ? "manual" : "unavailable",
        walletStatus: accountWallet ? bucket.usage.state() : manual ? wallet.state() : empty,
        usage: bucket?.usage.state() ?? empty,
        charges: bucket?.charges.state() ?? empty,
        keySpent: usage?.spent ?? null,
        keyRemaining: usage?.remaining ?? null,
        keyLimit: usage?.limit ?? null,
        budget: budgets.value[fingerprint(budgetScope(scope))] ?? null,
        compact: compact.value
      };
    },
    budget({ scope, value }) {
      if (value !== null && (!Number.isFinite(value) || value <= 0 || value >= 1e9 || Number(value.toFixed(2)) !== value)) return false;
      const id = fingerprint(budgetScope(scope));
      budgets.update((draft) => {
        if (value === null) delete draft[id];
        else draft[id] = value;
      });
      changed();
      return true;
    },
    compact(value) {
      compact.set(value);
      changed();
      return true;
    },
    async connect({ user, token: token2, provider }, caller) {
      if (!/^[1-9]\d{0,14}$/.test(user) || !/^[A-Za-z\d._~+/=-]{12,300}$/.test(token2)) return "denied";
      const version = ++walletGeneration;
      let value, binding;
      try {
        const config = await resolveProvider(provider);
        if (!config.key) return "denied";
        binding = fingerprint(config.key);
        value = await readWallet(user, token2);
      } catch (cause) {
        return cause instanceof ApiError && [401, 403].includes(cause.status) ? "denied" : "network";
      }
      if (version !== walletGeneration || disposed || caller.signal.aborted) return "canceled";
      try {
        if (!electron.safeStorage.isEncryptionAvailable()) return "storage";
        credentials.set({ user, encrypted: electron.safeStorage.encryptString(token2).toString("base64"), binding });
      } catch {
        return "storage";
      }
      wallet = new Source({ value, at: Date.now() }, 0, refreshInterval);
      changed();
      return "ready";
    },
    disconnect() {
      walletGeneration++;
      credentials.set(null);
      wallet = new Source();
      changed();
      return true;
    }
  });
  ctx.log.write("info", "SansanYe quota bar v2.1 ready");
};
const css = `/* The app owns the outer popover. All visual styling stays on this plugin's surfaces. */
.sq-panel {
  --ink: light-dark(#111317, #f7f8fb);
  --dim: light-dark(#626972, #abb2bd);
  --surface: light-dark(#fff, #191a1d);
  --soft: light-dark(#f5f6f8, #24262a);
  --press: light-dark(#ebedf0, #35373c);
  --line: light-dark(#10183312, #eff7ff17);
  --accent: light-dark(#0568cd, #70bfff);
  --accent-soft: light-dark(#eaf5ff, #122e48);
  --warn: light-dark(#a85200, #ffb767);
  --danger: light-dark(#be3524, #ff917c);
  --ok: light-dark(#009270,#42ddaf);
  --ease: cubic-bezier(.2,.72,.25,1);
  --lift: 0 1px 2px #09102a05, 0 5px 14px #09102a05;
  --start: 10px;
  box-sizing: border-box;
  width: 100%; min-width: 0;
  height: min(var(--sq-available, 524px), max(232px, calc(100dvh - 172px)));
  display: flex; flex-direction: column;
  position: relative;
  overflow: hidden; isolation: isolate;
  padding: 9px 10px 7px;
  border-radius: 12px;
  font: 13px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
  font-variant-numeric: tabular-nums;
  color: var(--ink); text-align: left;
  background: radial-gradient(ellipse 85% 35% at 94% 4%, light-dark(#c6edff38,#2486d51c),transparent), var(--surface);
}
.sq-panel[data-forward="no"] { --start: -10px }
.sq-panel *, .sq-panel *::before, .sq-panel *::after { box-sizing: border-box }
.sq-panel :is(p,h4) { margin: 0 }
.sq-panel :is(button,input) { font: inherit; font-variant-numeric: tabular-nums; color: inherit }
.sq-panel :where(button:not([role="switch"])) {
  appearance: none; cursor: pointer; background: transparent; padding: 0; margin: 0; border: 0;
  -webkit-tap-highlight-color: transparent; touch-action: manipulation;
}
.sq-panel button:disabled { opacity: .4; cursor: default }
.sq-panel button:focus-visible, .sq-panel label:focus-within { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 10px }
.sq-panel svg { display: inline-block; vertical-align: middle; flex: none }
.sq-panel b { font-weight: 590 }
.sq-panel small { font-size: 11px }
.sq-panel :is(.sq-flex,.sq-name,.sq-link,.sq-row>span,.sq-wallet span,.sq-wallet b,.sq-footer span,.sq-split span,.sq-entry b,.sq-block h4,.sq-tabs button) {
  display: flex; align-items: center; gap: 6px;
}
.sq-panel .sq-flex { justify-content: space-between }
.sq-header { flex: none; height: 32px; margin: 0 3px 4px 4px }
.sq-name, .sq-model { min-width: 0 }
.sq-name b, .sq-model { overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
.sq-name b { font-size: 14px; font-weight: 620; letter-spacing: -.16px }
.sq-name .sq-mark { width: 21px; height: 21px }
.sq-panel button.sq-inline {
  display: grid; place-items: center; border-radius: 50%; width: 31px; height: 31px; flex: none;
  border: 1px solid var(--line); background: light-dark(#ffffffab,#ffffff0b);
  box-shadow: var(--lift), inset 0 1px light-dark(white,#ffffff08);
}
.sq-panel button.sq-inline:hover:not(:disabled) { background: var(--soft) }
.sq-panel button.sq-spin:disabled { color: var(--accent); opacity: .95 }
.sq-content {
  display: grid; grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(min-content, 1fr);
  overflow-x:hidden; overflow-y:auto; min-height: 0; overscroll-behavior: contain; scrollbar-width: thin; flex: 1 1 auto;
  scrollbar-color: color-mix(in srgb,var(--dim) 26%,transparent) transparent;
}
.sq-view { display: flex; flex-direction: column; min-width: 0; padding: 3px 1px }
.sq-home { justify-content: space-between; gap: 5px }
.sq-total { display: flex; justify-content: space-between; align-items: center; padding: 2px 10px 3px 5px; gap: 5px }
.sq-figure { min-width: 0 }
.sq-topline { color: var(--dim); font-size: 12px }
.sq-amount { display: block; font-size: 35px; font-weight: 610; letter-spacing: -1.4px; line-height: 1.2; margin: 1px 0; overflow-wrap: anywhere }
.sq-amount.sq-long { font-size: 22px; letter-spacing: -.55px; text-wrap: balance }
.sq-amount > span { display: block }
.sq-panel .sq-link { gap: 2px; font-size: 12px; color: var(--accent); font-weight: 510 }
.sq-panel .sq-count { min-height: 20px }
.sq-panel .sq-link:hover { text-decoration: underline; text-underline-offset: 3px }
.sq-link svg, .sq-split svg:not(.sq-mark), .sq-wallet b svg { width: 12px; height: 12px }

/* A small, self-contained sky lens. No video, image file, canvas, or per-frame JS. */
.sq-orb {
  width: 65px; height: 65px; position: relative; isolation: isolate; flex: none; border-radius: 50%;
  box-shadow: 0 9px 17px -7px #008afe42, 0 2px 3px #1976dd1c;
  background: radial-gradient(ellipse at 32% 7%, #fff 1%, #cff5ff 22%, #70d5ff 53%, #1378ff 83%, #3252c8);
}
.sq-orb>div { position:absolute; inset:0; border-radius:inherit; overflow:hidden; transform: translateZ(0) }
.sq-orb i { display:block; position:absolute; inset:-24%; border-radius:47%; transform-origin: 54% 54% }
.sq-orb i:first-child {
  background:
    radial-gradient(ellipse 59% 29% at 55% 59%, #1881ff 0%,#00b3ffdd 37%,transparent 79%),
    radial-gradient(ellipse 45% 37% at 72% 48%,#098aff 7%,transparent 67%);
  transform: rotate(-29deg);
}
.sq-orb i:nth-child(2) {
  background:
    radial-gradient(ellipse 44% 19% at 35% 63%,#ffffffeb 5%,#d9f7ff8a 39%,transparent 75%),
    radial-gradient(ellipse 39% 30% at 71% 76%,#f9ffff 16%,#80dbff 63%,transparent 80%);
  transform: rotate(-30deg);
}
.sq-orb i:last-child {
  background:
    radial-gradient(ellipse 41% 22% at 33% 43%,#ffffffc9 2%,#e2fcff88 30%,transparent 72%),
    radial-gradient(ellipse 30% 19% at 66% 28%,#f7ffffd4 6%,transparent 86%);
  transform: rotate(-18deg);
}
.sq-orb::after {
  content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
  background:radial-gradient(ellipse at 36% 15%, #ffffffbc, transparent 24%), radial-gradient(circle at 48% 49%,transparent 57%,#dff7ff4d 66%,#fdffff99 71%);
  box-shadow: inset 1px 1px 2px #fff9,inset 0 -2px 4px #026bea26, inset 0 -9px 11px -10px #0077ff96;
}
.sq-budget { padding: 3px 5px 6px; color: var(--accent); font-size: 11px }
.sq-budget span { color: var(--dim) }
.sq-budget.sq-warn { color: var(--warn) }
.sq-budget.sq-over { color: var(--danger) }
.sq-track { margin-top: 5px; background: var(--line); border-radius: 5px; overflow: hidden }
.sq-track i { display:block; height: 4px; background: linear-gradient(90deg,color-mix(in srgb,currentColor 50%,white), currentColor); border-radius: inherit; transform-origin: left; transform: scaleX(var(--level)) }
.sq-trend {
  margin-top: 5px; border-radius: 17px; padding: 10px 12px 7px; position:relative;
  background:
    radial-gradient(ellipse 90% 100% at 95% 5%,light-dark(#d4f1ff94,#277bc140),transparent),
    linear-gradient(133deg,light-dark(#f3f9ff,#182739),light-dark(#e9f5ff,#102033));
  box-shadow: inset 0 0 0 1px light-dark(#3077ea0b,#529ae326), inset 0 2px 2px #ffffff0a;
}
.sq-trend .sq-label { font-size: 11.5px; min-height: 17px; color: var(--dim) }
.sq-label b { text-align:right; color: var(--ink); overflow-wrap:anywhere }
.sq-bars { display: flex; position:relative; gap: 2px; margin: 6px -6px 0; isolation: isolate }
.sq-bars::before {
  content:''; position:absolute; left:9px; right:9px; top:4px; height:17px; pointer-events:none; z-index:-1; opacity:.7;
  background: radial-gradient(circle at 1px .75px, light-dark(#537da333,#aacdff44) .7px, transparent .85px) 0 0/5px 16px;
}
.sq-panel .sq-day { display: grid; flex: 1; min-width: 0; gap: 3px; text-align: center; font-size: 10.5px; color:var(--dim); border-radius:8px }
.sq-plot { display: flex; align-items:flex-end; justify-content:center; height:39px; transform-origin:bottom }
.sq-plot i {
  display:block; width:min(18px,68%); height:100%; border-radius: 9px 9px 5px 5px;
  background: linear-gradient(180deg,#60cafa,#268ff6 65%,#2d81fc);
  box-shadow: inset 0 1px #ffffff5c, inset 0 -1px #0232b513;
  transform: scaleY(var(--level)); transform-origin: bottom;
}
.sq-day:last-child .sq-plot i { background: linear-gradient(#478fff,#365bec) }
.sq-panel .sq-plot .sq-zero { background: light-dark(#abc8e4,#6590b5) }
.sq-panel .sq-day:is(:hover,:focus-visible) { color:var(--accent); background: light-dark(#ffffff95,#e5f4ff12) }
.sq-day:is(:hover,:focus-visible) .sq-plot i { background: var(--accent) }
.sq-split { display:grid; grid-template-columns:1fr 1fr; gap:7px; margin: 2px 0 }
.sq-panel .sq-split > button {
  min-width:0; padding:9px 11px; text-align:left; border-radius:16px;
  background: var(--surface); border: 1px solid var(--line); box-shadow:var(--lift);
}
.sq-split span { color:var(--dim); font-size:11.5px; gap:4px }
.sq-split .sq-mark { width:16px; height:16px }
.sq-split span svg:last-child { margin-left:auto; opacity:.72 }
.sq-split b { display:block; margin-top:4px; font-size:17px; letter-spacing:-.35px; line-height:1.24; overflow-wrap:anywhere }
.sq-panel .sq-split button:hover, .sq-panel button.sq-row:hover, .sq-panel button.sq-wallet:hover { background:var(--soft) }
.sq-panel .sq-list .sq-flex { width:100%; padding:7px 5px; min-height:32px; text-align:left; border-radius:10px; line-height:1.3 }
.sq-list .sq-mark { height:18px; width:18px }
.sq-panel .sq-list span { color:var(--ink); gap:8px; font-size:12.5px }
.sq-row small { color:var(--dim); font-size:10.5px }
.sq-row b { font-size:13px }
.sq-wallet b { color:light-dark(#00775e,#4de7bf); font-size:15px; gap:3px }
.sq-wallet b svg { color:var(--dim) }
.sq-footer { flex:none; margin: 3px 5px 7px; min-height:17px; font-size:10.5px; color:var(--dim); flex-wrap:wrap }
.sq-footer i { width:6px; height:6px; background: var(--ok); border-radius:50% }
.sq-problem span:first-child { color:var(--warn) }
.sq-problem i { background:var(--warn) }
.sq-tabs {
  flex:none; display:grid; position:relative; grid-template-columns:repeat(3,minmax(0,1fr)); isolation:isolate;
  align-items:center; padding:4px; border-radius:24px; background:light-dark(#f3f4f6,#28292d);
  box-shadow: inset 0 0 0 1px var(--line);
}
.sq-tabs i { position:absolute; left:4px; width:calc((100% - 8px)/3); top:4px; bottom:4px; border-radius:19px;
  transform:translateX(calc(var(--tab) * 100%)); z-index:-1; background:light-dark(#fff,#47484e);
  box-shadow:0 1px 5px #00000015, 0 2px 2px #00000007, inset 0 1px 1px #ffffff29;
}
.sq-tabs button[aria-pressed] { justify-content:center; height:34px; border-radius:18px; color:var(--dim); font-weight:500; font-size:12px }
.sq-tabs button[aria-pressed=true] { color:var(--ink); font-weight:620 }
.sq-tabs button[aria-pressed=true] svg { stroke-width:2.15 }
.sq-tabs button:hover { color:var(--ink) }
.sq-tabs svg { width:17px; height:17px }

/* Details and settings follow the same contrast hierarchy as Overview. */
.sq-history { gap: 4px }
.sq-filters { display:flex; gap:3px; align-items:center; padding: 2px 0 4px; flex-wrap:wrap }
.sq-panel .sq-filters button { border-radius: 15px; font-size:11.5px; padding:6px 9px; color:var(--dim) }
.sq-panel .sq-filters button:hover { background:var(--soft); color:var(--ink) }
.sq-panel .sq-filters button[aria-pressed=true] { background:var(--ink); color:var(--surface); font-weight:550 }
.sq-panel .sq-filters .sq-sort { display:flex; align-items:center; gap:3px; margin-left:auto }
.sq-sort svg { width:13px; height:13px }
.sq-dayfilter { padding:6px 10px; font-size:11.5px; color:var(--accent); background:var(--accent-soft); border-radius:10px }
.sq-panel .sq-dayfilter button { font-size:11.5px }
.sq-table, .sq-page { display:flex; flex-direction:column; flex:1; min-width:0 }
.sq-table { overflow:clip; flex:1 0 auto }
.sq-table[aria-busy=true] { pointer-events:none }
.sq-panel button.sq-entry { position:relative; width:100%; text-align:left; padding:10px 7px; border-radius:13px }
.sq-panel button.sq-entry::after { content:""; position:absolute; bottom:0; left:7px; right:7px; height:1px; background:var(--line) }
.sq-panel button.sq-entry:is(:hover,[aria-expanded=true]) { background:var(--soft) }
.sq-panel button.sq-entry[aria-expanded=true]::after { opacity:0 }
.sq-entry b { flex:none; font-size:13px; gap:3px }
.sq-entry b svg { width:13px; height:13px; color:var(--dim) }
.sq-entry[aria-expanded=true] b svg { transform: rotate(180deg) }
.sq-model { font-weight:540; font-size:12px }
.sq-minor, .sq-pager, .sq-extra { color:var(--dim); font-size:11px; margin-top:4px }
.sq-minor span { white-space:nowrap }
.sq-extra { display:grid; grid-template-columns:1fr 1fr; gap:5px; margin-top:8px; border-top:1px solid var(--line); padding:8px 0 2px }
.sq-extra b { grid-column:1/-1; color:var(--accent); margin-top:3px; font-size:12px }
.sq-pager { margin-top:auto; padding:7px 4px 1px }
.sq-empty { text-align:center; flex:1; padding:34px 8px; font-size:13px; color:var(--dim); display:grid; place-content:center }
.sq-block { padding:12px 5px; border-bottom:1px solid var(--line) }
.sq-block:last-child { border:none }
.sq-block h4 { font-size:13px; font-weight:600 }
.sq-block p { font-size:11.5px; line-height:1.55; margin-top:5px; color:var(--dim) }
.sq-block [role=status] { color:var(--accent) }
.sq-block [role=alert] { color:var(--danger) }
.sq-form { margin-top:9px }
.sq-form label { flex:1; display:flex; align-items:center; padding:7px 11px; gap:5px; border:1px solid var(--line); border-radius:20px; min-width:0; background:var(--soft) }
.sq-form input { min-width:0; width:100%; outline:none; background:transparent; border:0; padding:0 }
.sq-panel button.sq-save { border-radius:18px; font-size:12px; font-weight:550; padding:8px 14px; background:var(--ink); color:var(--surface) }
.sq-panel button.sq-remove { padding:5px; font-size:12px; color:var(--dim) }
.sq-panel button.sq-remove:hover { color:var(--danger) }
.sq-smallrow { font-size:12px; margin-top:8px; overflow-wrap:anywhere }
.sq-smallrow span:first-child { color:var(--dim) }
.sq-panel button.sq-action { display:inline-flex; padding:10px 12px 0 0; font-size:11.5px }

/* Keep the native button's SDK tone and accessible name. */
button[aria-label="API 额度条"] {
  max-width:min(360px,68vw); font-variant-numeric:tabular-nums;
  border-radius:999px!important;
  background:linear-gradient(103deg, light-dark(#eef8ffed,#1b2e3ffa),light-dark(#ffffffef,#27282be8) 48%)!important;
  box-shadow:0 0 0 1px light-dark(#253b521a,#dfeeff20),inset 0 1px light-dark(#fff,#ffffff12),0 3px 10px #002f620a!important;
  backdrop-filter: blur(14px) saturate(130%);
}
@media (prefers-reduced-motion: no-preference) {
  .sq-panel { animation:sq-appear .24s var(--ease) both; transform-origin: 24% 96% }
  .sq-panel button:not([role=switch]), button[aria-label="API 额度条"] {
    transition:background-color .16s, color .16s, opacity .16s, transform .17s cubic-bezier(.18,.8,.26,1.12);
  }
  .sq-panel button:not(:disabled,[role=switch]):active, button[aria-label="API 额度条"]:active { transform:scale(.962) }
  .sq-panel .sq-tabs i { transition: transform .32s cubic-bezier(.21,.86,.22,1.09) }
  .sq-tabs [aria-pressed=true] svg { animation:sq-pick .32s var(--ease) }
  .sq-view { animation:sq-slide .21s var(--ease) both }
  .sq-page { animation:sq-rise .18s var(--ease) both }
  .sq-amount span { animation:sq-rise .33s var(--ease) both }
  .sq-extra { animation:sq-rise .2s var(--ease) both }
  .sq-entry b svg { transition:transform .2s var(--ease) }
  .sq-plot { animation:sq-draw .45s var(--ease) calc(.03s * var(--i)) backwards }
  .sq-plot i, .sq-track i { transition:transform .42s var(--ease) }
  .sq-track i { animation:sq-fill .5s var(--ease) backwards }
  .sq-orb { animation:sq-bloom .65s var(--ease) both }
  .sq-orb i { animation:sq-cloud 8s ease-in-out infinite alternate }
  .sq-orb i:nth-child(2) { animation-duration:6.8s; animation-delay:-2s; animation-direction:alternate-reverse }
  .sq-orb i:last-child { animation-duration:10s; animation-delay:-3s }
  .sq-orb>div { animation:sq-spin 2.5s linear infinite paused }
  .sq-flow>div { animation-play-state:running }
  .sq-spin svg { animation:sq-spin 1.25s linear infinite }
  .sq-table button.sq-entry:disabled { transition-delay:.12s }
}
@keyframes sq-appear { from { opacity:0; transform:translateY(6px) scale(.986) } }
@keyframes sq-rise { from { opacity:.25; transform:translateY(4px) } }
@keyframes sq-slide { from { opacity:.3; transform:translateX(var(--start)) } }
@keyframes sq-bloom { from { opacity:0; transform:scale(.82) rotate(-18deg) } }
@keyframes sq-cloud { from { rotate:-10deg; scale:1.02; translate:0 -2% } to { rotate:15deg; scale:1.14; translate:2% 4% } }
@keyframes sq-spin { to { rotate:360deg } }
@keyframes sq-pick { 0% { transform:scale(.9) } 56% { transform:scale(1.1) } 100% { transform:scale(1) } }
@keyframes sq-draw { from { transform:scaleY(.04) } }
@keyframes sq-fill { from { transform:scaleX(0) } }
@media (prefers-contrast: more) {
  .sq-panel { --dim: var(--ink); --line: light-dark(#596678,#a3afc1) }
  .sq-trend { background:var(--soft) }
}
@media (prefers-reduced-transparency: reduce) {
  button[aria-label="API 额度条"] { backdrop-filter:none; background:light-dark(#fff,#222)!important }
}
@media (pointer:coarse) { .sq-panel .sq-form input { font-size:16px } }

/* Fit the information to the available popover, including budget and mixed money rows. */
.sq-panel { container: sqsize / size }
@container sqsize (max-height: 512px) {
  .sq-home { gap: 3px }
  .sq-panel .sq-list .sq-flex { padding-block:5px; min-height:29px }
  .sq-total { padding-block:0 }
  .sq-panel .sq-split > button { padding-block:7px }
  .sq-trend { margin-top:3px; padding-block:8px 6px }
  .sq-plot { height:35px }
  .sq-budget { padding-bottom:4px }
  .sq-panel button.sq-entry { padding-block:8px }
}
@container sqsize (max-height: 484px) {
  .sq-amount { font-size:31px }
  .sq-amount.sq-long { font-size:20px }
  .sq-panel .sq-split > button { padding-block:6px }
  .sq-split b { margin-top:2px; font-size:16px }
  .sq-panel .sq-header { height:30px; margin-bottom:2px }
  .sq-trend { padding-block:6px 5px }
  .sq-plot { height:30px }
  .sq-bars { margin-top:3px }
  .sq-panel .sq-list .sq-flex { padding-block:4px; min-height:27px }
  .sq-orb { height:56px; width:56px }
  .sq-budget { padding-block:1px 3px }
  .sq-footer { margin-block:1px 5px }
  .sq-block { padding-block:8px }
  .sq-panel button.sq-entry { padding-block:7px }
}
@container sqsize (max-height: 433px) {
  .sq-amount { font-size:27px }
  .sq-amount.sq-long { font-size:18px }
  .sq-panel .sq-count { min-height:17px }
  .sq-panel .sq-split > button { padding:5px 8px }
  .sq-plot { height:25px }
  .sq-tabs button[aria-pressed] { height:30px }
}
@container sqsize (max-width: 280px) {
  .sq-panel .sq-filters button { padding-inline:6px }
  .sq-amount.sq-long { font-size:18px }
  .sq-row small { font-size:10px }
  .sq-panel .sq-list span { gap:5px }
  .sq-split b { font-size:15px }
  .sq-orb { width:53px; height:53px }
  .sq-panel .sq-split > button { padding-inline:7px }
}
@container sqsize (min-height: 486px) {
  .sq-home:not(:has(.sq-budget)) .sq-trend { margin-top:12px; padding-block:11px 8px }
  .sq-home:not(:has(.sq-budget)) .sq-plot { height:50px }
  .sq-home:not(:has(.sq-budget)) .sq-list .sq-flex { padding-block:7px }
}
`;
var _tmpl$ = /* @__PURE__ */ web.template(`<svg width=16 height=16 viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=1.7 stroke-linecap=round stroke-linejoin=round aria-hidden=true><path>`), _tmpl$2 = /* @__PURE__ */ web.template(`<svg><path d="M12 6v6l3.4 2.2"fill=none stroke=#fff stroke-width=2 stroke-linecap=round></svg>`, false, true, false), _tmpl$3 = /* @__PURE__ */ web.template(`<svg><path fill=#fff d="M6 13h3v3H6zm5 0h3v3h-3z"></svg>`, false, true, false), _tmpl$4 = /* @__PURE__ */ web.template(`<svg><circle cx=17.5 cy=7.4 r=2.1 fill=#fff></svg>`, false, true, false), _tmpl$5 = /* @__PURE__ */ web.template(`<svg><path d="M22 12h-5a2.5 2.5 0 1 0 0 5h5"fill=#008b70></svg>`, false, true, false), _tmpl$6 = /* @__PURE__ */ web.template(`<svg><circle cx=17.7 cy=14.5 r=1 fill=white></svg>`, false, true, false), _tmpl$7 = /* @__PURE__ */ web.template(`<svg class=sq-mark width=19 height=19 viewBox="0 0 24 24"aria-hidden=true><path></path><path>`), _tmpl$8 = /* @__PURE__ */ web.template(`<div class=sq-trend><div class="sq-label sq-flex"><span></span><b></b></div><div class=sq-bars>`), _tmpl$9 = /* @__PURE__ */ web.template(`<button type=button class=sq-day><span class=sq-plot><i></i></span><span>`), _tmpl$0 = /* @__PURE__ */ web.template(`<div class=sq-budget><div class=sq-flex><span>项目预算 </span><b></b></div><div class=sq-track role=progressbar aria-label=项目预算使用率 aria-valuemin=0 aria-valuemax=100><i>`), _tmpl$1 = /* @__PURE__ */ web.template(`<section class=sq-panel aria-label=用量与账单><header class="sq-flex sq-header"><span class=sq-name><b></b></span><button type=button aria-label=刷新账单 title=刷新账单 class="sq-inline sq-refresh"></button></header><nav class=sq-tabs aria-label=费用视图><i aria-hidden=true>`), _tmpl$10 = /* @__PURE__ */ web.template(`<div class=sq-empty>`), _tmpl$11 = /* @__PURE__ */ web.template(`<div class="sq-view sq-home"><div class=sq-hero><div class=sq-total><div class=sq-figure><span class=sq-topline></span><strong class=sq-amount></strong><button type=button class="sq-link sq-count"></button></div><div aria-hidden=true class=sq-orb><div><i></i><i></i><i></i></div></div></div></div><div class=sq-split><button type=button><span>本对话 </span><b></b></button><button type=button><span>项目今日 </span><b></b></button></div><div class=sq-list><button type=button class="sq-flex sq-row"><span>最近入账 <small></small></span><b></b></button><div class="sq-flex sq-row"><span title=同一密钥在其他项目和客户端的消费也会计入>密钥累计</span><b></b></div><button type=button class="sq-flex sq-wallet"><span></span><b>`), _tmpl$12 = /* @__PURE__ */ web.template(`<button type=button class=sq-sort>`), _tmpl$13 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-dayfilter"><b></b><button type=button class=sq-link>清除日期 ×`), _tmpl$14 = /* @__PURE__ */ web.template(`<div class="sq-view sq-history"><div class=sq-filters></div><div class=sq-table>`), _tmpl$15 = /* @__PURE__ */ web.template(`<button type=button class=sq-remove>移除`), _tmpl$16 = /* @__PURE__ */ web.template(`<p>`), _tmpl$17 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-smallrow"><span>账户余额</span><b>`), _tmpl$18 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-smallrow"><span>密钥剩余</span><b>`), _tmpl$19 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-smallrow"><span>密钥上限</span><b>`), _tmpl$20 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-smallrow"><span>余额更新</span><span>`), _tmpl$21 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-smallrow"><span>账单更新</span><span>`), _tmpl$22 = /* @__PURE__ */ web.template(`<button type=button class="sq-link sq-action">账户设置 `), _tmpl$23 = /* @__PURE__ */ web.template(`<button type=button class="sq-link sq-action">`), _tmpl$24 = /* @__PURE__ */ web.template(`<button type=button class="sq-link sq-action">移除手动授权`), _tmpl$25 = /* @__PURE__ */ web.template(`<div class="sq-view sq-preferences"><div class=sq-block><h4>项目预算</h4><p>按本项目已确认的人民币支出计算。用到 85% 时提醒，超出后仍可调用。</p><form class="sq-flex sq-form"><label>¥<input type=text inputmode=decimal aria-label=项目预算金额 placeholder=输入金额></label><button type=submit class=sq-save>保存</button></form></div><div class="sq-block sq-flex"><span>精简额度条</span></div><div class=sq-block><h4></h4><p>`), _tmpl$26 = /* @__PURE__ */ web.template(`<div class=sq-content>`), _tmpl$27 = /* @__PURE__ */ web.template(`<span>/<!> 账单已核对`), _tmpl$28 = /* @__PURE__ */ web.template(`<footer class="sq-flex sq-footer"><span role=status><i>`), _tmpl$29 = /* @__PURE__ */ web.template(`<span>`), _tmpl$30 = /* @__PURE__ */ web.template(`<button type=button>`), _tmpl$31 = /* @__PURE__ */ web.template(`<div class=sq-empty>明细读取失败，请点右上角刷新`), _tmpl$32 = /* @__PURE__ */ web.template(`<div class="sq-flex sq-pager"><button type=button aria-label=上一页 class=sq-inline></button><span>共 <!> 笔 <!> / </span><button type=button aria-label=下一页 class=sq-inline>`), _tmpl$33 = /* @__PURE__ */ web.template(`<div class=sq-page>`), _tmpl$34 = /* @__PURE__ */ web.template(`<div class=sq-extra><span>输入 </span><span>输出 </span><span>缓存读 </span><span>缓存写 </span><b> `), _tmpl$35 = /* @__PURE__ */ web.template(`<button type=button class=sq-entry><div class=sq-flex><span class=sq-model></span><b></b></div><div class="sq-flex sq-minor"><span></span><span> Tokens`), _tmpl$36 = /* @__PURE__ */ web.template(`<button type=button><span>`);
const title = "API 额度条";
const emblems = {
  balance: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" opacity=".24" fill-rule="evenodd" d="M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1m0 2a5 5 0 1 0 0 10A5 5 0 0 0 8 3"/><path fill="currentColor" d="M8 1a7 7 0 1 1-7 7h2a5 5 0 1 0 5-5z"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>'
};
const shapes = {
  refresh: "M20 5v5h-5 M4 19v-5h5 M5.1 9a7.5 7.5 0 0 1 13.5-2L20 10 M4 14l1.4 3a7.5 7.5 0 0 0 13.5-2",
  overview: "M11 3a9 9 0 1 0 10 10H11V3Zm3 0v7h7a8 8 0 0 0-7-7Z",
  list: "M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-3.5-2-3.5 2-3.5-2L5 21V4Zm4 4h6m-6 4h6",
  controls: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  external: "M7 17 17 7 M7 7h10v10",
  sort: "M5 5v14m-3-3 3 3 3-3M10 6h11M10 11h8m-8 5h5"
};
function Icon(props) {
  return (() => {
    var _el$ = _tmpl$(), _el$2 = _el$.firstChild;
    web.effect(() => web.setAttribute(_el$2, "d", shapes[props.name]));
    return _el$;
  })();
}
const marks = {
  folder: ["#1494fc", "#5ad2ff", "M2 7a4 4 0 0 1 4-4h3l3 2h6a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z", "M2 11a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v6a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z"],
  chat: ["#426aff", "#68bcff", "M4 16c-1.4-1.6-2-3-2-5C2 6 6.5 2.6 12 2.6S22 6 22 11s-4.5 8.6-10 8.6c-1 0-2-.1-3-.4l-5.8 2.3Z", "M3 15a8 8 0 0 1-1-4C2 6 6.5 2.6 12 2.6c3.4 0 6.4 1.3 8.1 3.4C12 6 7 8.5 3 15Z"],
  date: ["#ff8d32", "#ffca52", "M2 8a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4ZM7 2h2v4H7zm8 0h2v4h-2z", "M2 10h20v8a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z"],
  wallet: ["#00a581", "#28d9a4", "M2 9q0-3 3-4l12-3q3-.4 3 3v13H2Z", "M2 10a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a4 4 0 0 1-4-4Z"],
  key: ["#ec9950", "#ffd346", "M11 13a6.8 6.8 0 1 1 4 3l-2 2h-3v3H3v-4Z", "M10 9a6.6 6.6 0 1 1 13.2 0A6.6 6.6 0 0 1 10 9Z"],
  clock: ["#8255ec", "#bd8cfa", "M2 12a10 10 0 1 1 20 0 10 10 0 0 1-20 0Z", "M2.6 15.5A10 10 0 0 1 20 6c-6.5.5-13 3-17.4 9.5Z"]
};
function Mark(props) {
  const m = marks[props.name];
  return (() => {
    var _el$3 = _tmpl$7(), _el$4 = _el$3.firstChild, _el$5 = _el$4.nextSibling;
    web.insert(_el$3, web.createComponent(solidJs.Show, {
      get when() {
        return props.name === "clock";
      },
      get children() {
        return _tmpl$2();
      }
    }), null);
    web.insert(_el$3, web.createComponent(solidJs.Show, {
      get when() {
        return props.name === "date";
      },
      get children() {
        return _tmpl$3();
      }
    }), null);
    web.insert(_el$3, web.createComponent(solidJs.Show, {
      get when() {
        return props.name === "key";
      },
      get children() {
        return _tmpl$4();
      }
    }), null);
    web.insert(_el$3, web.createComponent(solidJs.Show, {
      get when() {
        return props.name === "wallet";
      },
      get children() {
        return [_tmpl$5(), _tmpl$6()];
      }
    }), null);
    web.effect((_p$) => {
      var _v$ = m[0], _v$2 = m[2], _v$3 = m[1], _v$4 = m[3];
      _v$ !== _p$.e && web.setAttribute(_el$4, "fill", _p$.e = _v$);
      _v$2 !== _p$.t && web.setAttribute(_el$4, "d", _p$.t = _v$2);
      _v$3 !== _p$.a && web.setAttribute(_el$5, "fill", _p$.a = _v$3);
      _v$4 !== _p$.o && web.setAttribute(_el$5, "d", _p$.o = _v$4);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0
    });
    return _el$3;
  })();
}
const tabs = ["概览", "明细", "设置"];
const tabIcons = {
  "概览": "overview",
  "明细": "list",
  "设置": "controls"
};
const filterLabels = {
  project: "整个项目",
  session: "本对话",
  unknown: "待核对"
};
const filters = ["project", "session", "unknown"];
const formatCount = (value) => value.toLocaleString("zh-CN");
const formatDate = (at) => {
  const day = new Date(at);
  return day.getMonth() + 1 + "月" + day.getDate() + "日";
};
function Trend(props) {
  const [focus, setFocus] = solidJs.createSignal();
  const daily = () => props.data.daily;
  const plot = solidJs.createMemo(() => {
    const mixed = daily().some((d) => d.total.usd > 0 || d.total.unknown > 0);
    const amounts = daily().map((d) => mixed ? d.total.calls : d.total.cny);
    const peak = Math.max(1e-6, ...amounts);
    const sum = amounts.reduce((a, b) => a + b, 0);
    return {
      mixed,
      label: mixed ? formatCount(sum) + " 笔" : money(sum),
      bars: amounts.map((v) => v ? Math.max(0.12, v / peak) : 0)
    };
  });
  const detail = (index) => {
    const item = daily()[index];
    return formatDate(item.date) + " · " + item.total.calls + " 笔 · " + total(item.total, true);
  };
  return (() => {
    var _el$1 = _tmpl$8(), _el$10 = _el$1.firstChild, _el$11 = _el$10.firstChild, _el$12 = _el$11.nextSibling, _el$13 = _el$10.nextSibling;
    web.insert(_el$11, (() => {
      var _c$ = web.memo(() => focus() != null);
      return () => _c$() ? formatDate(daily()[focus()].date) + " · " + daily()[focus()].total.calls + " 笔" : plot().mixed ? "近 7 天调用" : "近 7 天支出";
    })());
    web.insert(_el$12, (() => {
      var _c$2 = web.memo(() => focus() != null);
      return () => _c$2() ? total(daily()[focus()].total) : plot().label;
    })());
    web.insert(_el$13, web.createComponent(solidJs.Index, {
      get each() {
        return daily();
      },
      children: (day, i) => (() => {
        var _el$14 = _tmpl$9(), _el$15 = _el$14.firstChild, _el$16 = _el$15.firstChild, _el$17 = _el$15.nextSibling;
        web.addEventListener(_el$14, "click", () => props.select(day().date));
        _el$14.addEventListener("mouseleave", () => setFocus(void 0));
        _el$14.addEventListener("mouseenter", () => setFocus(i));
        _el$14.addEventListener("blur", () => setFocus(void 0));
        _el$14.addEventListener("focus", () => setFocus(i));
        web.setStyleProperty(_el$15, "--i", i);
        web.insert(_el$17, () => i === 6 ? "今" : new Date(day().date).getDate());
        web.effect((_p$) => {
          var _v$5 = detail(i), _v$6 = detail(i), _v$7 = !plot().bars[i], _v$8 = plot().bars[i] || 0.052;
          _v$5 !== _p$.e && web.setAttribute(_el$14, "aria-label", _p$.e = _v$5);
          _v$6 !== _p$.t && web.setAttribute(_el$14, "title", _p$.t = _v$6);
          _v$7 !== _p$.a && _el$16.classList.toggle("sq-zero", _p$.a = _v$7);
          _v$8 !== _p$.o && web.setStyleProperty(_el$16, "--level", _p$.o = _v$8);
          return _p$;
        }, {
          e: void 0,
          t: void 0,
          a: void 0,
          o: void 0
        });
        return _el$14;
      })()
    }));
    return _el$1;
  })();
}
function Budget(props) {
  const left = () => (props.data.budget ?? 0) - props.data.project.cny;
  const fraction = () => props.data.project.cny / (props.data.budget || 1);
  return web.createComponent(solidJs.Show, {
    get when() {
      return props.data.budget != null;
    },
    get children() {
      var _el$18 = _tmpl$0(), _el$19 = _el$18.firstChild, _el$20 = _el$19.firstChild;
      _el$20.firstChild;
      var _el$22 = _el$20.nextSibling, _el$23 = _el$19.nextSibling, _el$24 = _el$23.firstChild;
      web.insert(_el$20, () => money(props.data.budget), null);
      web.insert(_el$22, (() => {
        var _c$3 = web.memo(() => left() < 0);
        return () => _c$3() ? "超出 " : props.data.project.unknown ? "最多剩 " : "可用 ";
      })(), null);
      web.insert(_el$22, () => money(Math.abs(left())), null);
      web.effect((_p$) => {
        var _v$9 = !!(fraction() >= 0.85), _v$0 = !!(fraction() >= 1), _v$1 = Math.round(Math.min(1, fraction()) * 100), _v$10 = Math.min(1, Math.max(0, fraction()));
        _v$9 !== _p$.e && _el$18.classList.toggle("sq-warn", _p$.e = _v$9);
        _v$0 !== _p$.t && _el$18.classList.toggle("sq-over", _p$.t = _v$0);
        _v$1 !== _p$.a && web.setAttribute(_el$23, "aria-valuenow", _p$.a = _v$1);
        _v$10 !== _p$.o && web.setStyleProperty(_el$24, "--level", _p$.o = _v$10);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0,
        o: void 0
      });
      return _el$18;
    }
  });
}
const gui = gui$1.Plugin.define({
  os: ["macos"],
  icons: emblems,
  main,
  setup(ctx) {
    ctx.add(gui$1.Style, css);
    const bridge = ctx.main(Meter);
    const [reading, setReading] = solidJs.createSignal();
    const [fault, setFault] = solidJs.createSignal(false);
    const [busy, setBusy] = solidJs.createSignal(false);
    const [filter, setFilter] = solidJs.createSignal("project");
    const [page, setPage] = solidJs.createSignal(0);
    const [day, setDay] = solidJs.createSignal(null);
    const [byCost, setByCost] = solidJs.createSignal(false);
    const [flash, setFlash] = solidJs.createSignal("");
    let flashTimer;
    function feedback(message) {
      clearTimeout(flashTimer);
      setFlash(message);
      flashTimer = setTimeout(() => setFlash(""), 2600);
    }
    const [tab, chooseTab] = solidJs.createSignal("概览");
    const [forward, setForward] = solidJs.createSignal(true);
    function setTab(next) {
      solidJs.batch(() => chooseTab((prev) => {
        if (prev !== next) setForward(tabs.indexOf(next) > tabs.indexOf(prev));
        return next;
      }));
    }
    const scope = solidJs.createMemo(() => {
      const session = ctx.sessions.current();
      if (!session?.server.builtin || !session.directory) return;
      const projectID = session.project?.id ?? "";
      const root2 = projectID === "global" ? session.directory : session.listedProject?.worktree ?? session.project?.worktree ?? session.directory;
      return {
        session: session.id,
        projectID,
        root: root2,
        provider: ctx.screen.current()?.composer.model()?.providerID ?? ""
      };
    });
    const scopeKey = solidJs.createMemo(() => JSON.stringify(scope()));
    const query2 = solidJs.createMemo(() => JSON.stringify([filter(), page(), day(), byCost()]));
    const current = () => {
      const value = reading();
      return value && value.key === scopeKey() ? value.data : void 0;
    };
    let active = true;
    let load;
    let revision = 0;
    let scheduled;
    const notify = bridge.on("updated", () => {
      clearTimeout(scheduled);
      scheduled = setTimeout(() => load?.(), 90);
    });
    solidJs.onCleanup(() => {
      active = false;
      clearTimeout(scheduled);
      clearTimeout(flashTimer);
      notify();
    });
    const selectDetails = (value, date = null) => solidJs.batch(() => {
      setTab("明细");
      setFilter(value);
      setDay(date);
      setByCost(false);
      setPage(0);
    });
    solidJs.createEffect(() => {
      scopeKey();
      solidJs.batch(() => {
        setTab("概览");
        setFilter("project");
        setPage(0);
        setFault(false);
        setDay(null);
        setByCost(false);
        setFlash("");
      });
    });
    solidJs.createEffect(() => {
      const key2 = scopeKey();
      const selected = scope();
      const selection = query2();
      const args = {
        filter: filter(),
        page: page(),
        day: day(),
        byCost: byCost()
      };
      if (!selected) {
        load = void 0;
        return;
      }
      const controller = new AbortController();
      const request = async (force = false) => {
        const version = ++revision;
        if (force) setBusy(true);
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(16e3)]);
          const data = await bridge.snapshot({
            scope: selected,
            ...args,
            refresh: force
          }, {
            signal
          });
          if (controller.signal.aborted || !active || version !== revision) return;
          if (force && data.enabled && [data.usage, data.charges, data.walletStatus].every((s) => !s.busy && s.error === "none")) {
            feedback("已是最新读数");
          }
          solidJs.batch(() => {
            setReading({
              key: key2,
              query: selection,
              data
            });
            if (data.page !== args.page) setPage(data.page);
            setFault(false);
          });
        } catch {
          if (active && !controller.signal.aborted && version === revision) setFault(true);
        } finally {
          if (active && version === revision) setBusy(false);
        }
      };
      load = request;
      void request();
      const poll = setInterval(() => {
        if (document.visibilityState === "visible") void request();
      }, 15e3);
      const resume = () => {
        if (document.visibilityState === "visible") void request();
      };
      document.addEventListener("visibilitychange", resume);
      solidJs.onCleanup(() => {
        controller.abort();
        clearInterval(poll);
        document.removeEventListener("visibilitychange", resume);
      });
    });
    const error = (message) => ctx.toast.show({
      title: message,
      variant: "error"
    });
    async function connect(provider) {
      const user = await ctx.dialogs.prompt({
        title: "关联 api.foo 钱包",
        description: "填写 api.foo「个人资料」中的数字用户 ID。",
        placeholder: "用户 ID",
        submit: "下一步"
      });
      if (user == null) return;
      const token2 = await ctx.dialogs.prompt({
        title: "输入账户访问令牌",
        description: "从「安全与访问」复制有查看权限的令牌。令牌将加密保存在本机。",
        placeholder: "账户访问令牌",
        secret: true,
        submit: "连接钱包"
      });
      if (!token2) return;
      try {
        const result = await bridge.connect({
          provider,
          user: user.trim(),
          token: token2.trim()
        }, {
          signal: AbortSignal.timeout(14e3)
        });
        if (result === "canceled") return;
        if (result === "ready") ctx.toast.show({
          title: "钱包已连接",
          variant: "success"
        });
        else error({
          denied: "请核对用户 ID、令牌和查看权限",
          network: "钱包暂时无法连接",
          storage: "本机钥匙串暂时不可用"
        }[result]);
      } catch {
        error("连接失败，请重试");
      }
    }
    function Panel(props) {
      const data = () => scope()?.session === props.input.session.id ? current() : void 0;
      const project = () => props.input.session.listedProject?.name || props.input.session.project?.name || props.input.session.directory.split("/").filter(Boolean).at(-1) || "/";
      const [expanded, setExpanded] = solidJs.createSignal();
      const syncing = () => busy() || !!data()?.usage.busy || !!data()?.charges.busy || !!data()?.walletStatus.busy;
      const ready = () => reading()?.query === query2();
      const currentTab = () => tabs.indexOf(tab());
      function moveTab(e) {
        const offset = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (!offset) return;
        e.preventDefault();
        e.stopPropagation();
        const index = (currentTab() + offset + tabs.length) % tabs.length;
        setTab(tabs[index]);
        const nav = e.currentTarget;
        nav.querySelectorAll("button")[index]?.focus();
      }
      const [draft, setDraft] = solidJs.createSignal();
      const [budgetError, setBudgetError] = solidJs.createSignal("");
      const [notice, setNotice] = solidJs.createSignal("");
      const [saving, setSaving] = solidJs.createSignal(false);
      solidJs.createEffect(() => {
        scopeKey();
        setDraft(void 0);
        setNotice("");
        setBudgetError("");
      });
      solidJs.createEffect(() => {
        query2();
        scopeKey();
        setExpanded(void 0);
      });
      const saveBudget = async (clear) => {
        const selected = scope();
        if (!selected || saving()) return;
        const value = (draft() ?? String(data()?.budget ?? "")).trim();
        if (!clear && (!/^\d{1,9}(\.\d{1,2})?$/.test(value) || Number(value) <= 0)) {
          setBudgetError("请输入正数，最多两位小数");
          return;
        }
        setSaving(true);
        try {
          const ok = await bridge.budget({
            scope: selected,
            value: clear ? null : Number(value)
          });
          if (!ok) throw new Error();
          if (selected.session === scope()?.session) {
            setDraft(void 0);
            setBudgetError("");
            setNotice(clear ? "已移除预算" : "已保存预算");
            load?.();
          }
        } catch {
          error("项目预算未能保存");
        } finally {
          setSaving(false);
        }
      };
      const refresh = () => {
        if (syncing()) return;
        setFlash("");
        load?.(true);
      };
      const disconnect = async () => {
        props.input.close();
        const yes = await ctx.dialogs.confirm({
          title: "移除手动连接的账户？",
          description: "这会清除额度条保存的访问令牌。密钥自带的余额查询仍可使用。",
          confirm: "移除",
          danger: true
        });
        if (yes) await bridge.disconnect().catch(() => error("暂时无法断开"));
      };
      return (() => {
        var _el$25 = _tmpl$1(), _el$26 = _el$25.firstChild, _el$27 = _el$26.firstChild, _el$28 = _el$27.firstChild, _el$29 = _el$27.nextSibling, _el$30 = _el$26.nextSibling;
        _el$30.firstChild;
        web.insert(_el$27, web.createComponent(Mark, {
          name: "folder"
        }), _el$28);
        web.insert(_el$28, project);
        web.addEventListener(_el$29, "click", refresh);
        web.insert(_el$29, web.createComponent(Icon, {
          name: "refresh"
        }));
        web.insert(_el$25, web.createComponent(solidJs.Show, {
          get when() {
            return data();
          },
          get fallback() {
            return (() => {
              var _el$32 = _tmpl$10();
              web.insert(_el$32, () => fault() ? "读取失败，请点右上角刷新" : "正在读取项目账单…");
              return _el$32;
            })();
          },
          children: (record) => [(() => {
            var _el$33 = _tmpl$26();
            web.insert(_el$33, web.createComponent(solidJs.Show, {
              get when() {
                return tab() === "概览";
              },
              get children() {
                var _el$34 = _tmpl$11(), _el$35 = _el$34.firstChild, _el$36 = _el$35.firstChild, _el$37 = _el$36.firstChild, _el$38 = _el$37.firstChild, _el$39 = _el$38.nextSibling, _el$40 = _el$39.nextSibling, _el$41 = _el$37.nextSibling, _el$42 = _el$35.nextSibling, _el$43 = _el$42.firstChild, _el$44 = _el$43.firstChild, _el$45 = _el$44.firstChild, _el$46 = _el$44.nextSibling, _el$47 = _el$43.nextSibling, _el$48 = _el$47.firstChild, _el$49 = _el$48.firstChild, _el$50 = _el$48.nextSibling, _el$51 = _el$42.nextSibling, _el$52 = _el$51.firstChild, _el$53 = _el$52.firstChild, _el$54 = _el$53.firstChild, _el$55 = _el$54.nextSibling, _el$56 = _el$53.nextSibling, _el$57 = _el$52.nextSibling, _el$58 = _el$57.firstChild, _el$59 = _el$58.firstChild, _el$60 = _el$58.nextSibling, _el$61 = _el$57.nextSibling, _el$62 = _el$61.firstChild, _el$63 = _el$62.nextSibling;
                web.insert(_el$38, () => record().project.unknown ? "项目已确认支出" : "项目累计支出");
                web.insert(_el$39, web.createComponent(solidJs.Show, {
                  keyed: true,
                  get when() {
                    return web.memo(() => !!(!record().local && !record().project.calls))() ? "—" : total(record().project);
                  },
                  children: (value) => (() => {
                    var _el$114 = _tmpl$29();
                    web.insert(_el$114, value);
                    return _el$114;
                  })()
                }));
                web.addEventListener(_el$40, "click", () => selectDetails(record().project.unknown ? "unknown" : "project"));
                web.insert(_el$40, (() => {
                  var _c$4 = web.memo(() => !!record().project.unknown);
                  return () => _c$4() ? record().project.unknown + " 笔待核对" : formatCount(record().project.calls) + " 笔调用";
                })(), null);
                web.insert(_el$40, web.createComponent(Icon, {
                  name: "right"
                }), null);
                web.insert(_el$35, web.createComponent(Budget, {
                  get data() {
                    return record();
                  }
                }), null);
                web.insert(_el$35, web.createComponent(Trend, {
                  get data() {
                    return record();
                  },
                  select: (date) => selectDetails("project", date)
                }), null);
                web.addEventListener(_el$43, "click", () => selectDetails("session"));
                web.insert(_el$44, web.createComponent(Mark, {
                  name: "chat"
                }), _el$45);
                web.insert(_el$44, web.createComponent(Icon, {
                  name: "right"
                }), null);
                web.insert(_el$46, (() => {
                  var _c$5 = web.memo(() => !!(record().local || record().session.calls));
                  return () => _c$5() ? total(record().session) : "—";
                })());
                web.addEventListener(_el$47, "click", () => selectDetails("project", record().daily[6].date));
                web.insert(_el$48, web.createComponent(Mark, {
                  name: "date"
                }), _el$49);
                web.insert(_el$48, web.createComponent(Icon, {
                  name: "right"
                }), null);
                web.insert(_el$50, (() => {
                  var _c$6 = web.memo(() => !!record().local);
                  return () => _c$6() ? total(record().today) : "—";
                })());
                web.addEventListener(_el$52, "click", () => selectDetails("session"));
                web.insert(_el$53, web.createComponent(Mark, {
                  name: "clock"
                }), _el$54);
                web.insert(_el$55, () => stamp$1(record().latest?.time ?? null));
                web.insert(_el$56, () => latest(record().latest));
                web.insert(_el$58, web.createComponent(Mark, {
                  name: "key"
                }), _el$59);
                web.insert(_el$60, () => money(record().keySpent));
                web.addEventListener(_el$61, "click", () => setTab("设置"));
                web.insert(_el$62, web.createComponent(Mark, {
                  name: "wallet"
                }), null);
                web.insert(_el$62, () => record().wallet == null && record().keyRemaining != null ? "密钥剩余" : "钱包余额", null);
                web.insert(_el$63, (() => {
                  var _c$7 = web.memo(() => !!(record().wallet != null || record().keyRemaining != null));
                  return () => _c$7() ? money(record().wallet ?? record().keyRemaining) : record().usage.busy ? "同步中" : "查看设置";
                })(), null);
                web.insert(_el$63, web.createComponent(Icon, {
                  name: "right"
                }), null);
                web.effect((_p$) => {
                  var _v$16 = total(record().project, true), _v$17 = !!(total(record().project).length > 10), _v$18 = !!syncing(), _v$19 = total(record().session, true), _v$20 = total(record().today, true), _v$21 = latest(record().latest, true), _v$22 = money(record().keySpent, "¥", true);
                  _v$16 !== _p$.e && web.setAttribute(_el$39, "title", _p$.e = _v$16);
                  _v$17 !== _p$.t && _el$39.classList.toggle("sq-long", _p$.t = _v$17);
                  _v$18 !== _p$.a && _el$41.classList.toggle("sq-flow", _p$.a = _v$18);
                  _v$19 !== _p$.o && web.setAttribute(_el$43, "title", _p$.o = _v$19);
                  _v$20 !== _p$.i && web.setAttribute(_el$47, "title", _p$.i = _v$20);
                  _v$21 !== _p$.n && web.setAttribute(_el$52, "title", _p$.n = _v$21);
                  _v$22 !== _p$.s && web.setAttribute(_el$60, "title", _p$.s = _v$22);
                  return _p$;
                }, {
                  e: void 0,
                  t: void 0,
                  a: void 0,
                  o: void 0,
                  i: void 0,
                  n: void 0,
                  s: void 0
                });
                return _el$34;
              }
            }), null);
            web.insert(_el$33, web.createComponent(solidJs.Show, {
              get when() {
                return tab() === "明细";
              },
              get children() {
                var _el$64 = _tmpl$14(), _el$65 = _el$64.firstChild, _el$70 = _el$65.nextSibling;
                web.insert(_el$65, web.createComponent(solidJs.For, {
                  each: filters,
                  children: (value) => (() => {
                    var _el$115 = _tmpl$30();
                    web.addEventListener(_el$115, "click", () => selectDetails(value, day()));
                    web.insert(_el$115, () => filterLabels[value]);
                    web.effect(() => web.setAttribute(_el$115, "aria-pressed", filter() === value));
                    return _el$115;
                  })()
                }), null);
                web.insert(_el$65, web.createComponent(solidJs.Show, {
                  get when() {
                    return filter() !== "unknown";
                  },
                  get children() {
                    var _el$66 = _tmpl$12();
                    web.addEventListener(_el$66, "click", () => solidJs.batch(() => {
                      setByCost((v) => !v);
                      setPage(0);
                    }));
                    web.insert(_el$66, web.createComponent(Icon, {
                      name: "sort"
                    }), null);
                    web.insert(_el$66, () => byCost() ? "费用" : "时间", null);
                    web.effect((_p$) => {
                      var _v$23 = byCost() ? "恢复时间倒序" : "按费用从高到低，人民币和美元分开排列", _v$24 = byCost();
                      _v$23 !== _p$.e && web.setAttribute(_el$66, "title", _p$.e = _v$23);
                      _v$24 !== _p$.t && web.setAttribute(_el$66, "aria-pressed", _p$.t = _v$24);
                      return _p$;
                    }, {
                      e: void 0,
                      t: void 0
                    });
                    return _el$66;
                  }
                }), null);
                web.insert(_el$64, web.createComponent(solidJs.Show, {
                  get when() {
                    return day() != null;
                  },
                  get children() {
                    var _el$67 = _tmpl$13(), _el$68 = _el$67.firstChild, _el$69 = _el$68.nextSibling;
                    web.insert(_el$68, () => formatDate(day()));
                    web.addEventListener(_el$69, "click", () => selectDetails(filter()));
                    return _el$67;
                  }
                }), _el$70);
                web.insert(_el$70, web.createComponent(solidJs.Show, {
                  get when() {
                    return ready() || !fault();
                  },
                  get fallback() {
                    return _tmpl$31();
                  },
                  get children() {
                    return web.createComponent(solidJs.Show, {
                      keyed: true,
                      get when() {
                        return reading()?.query;
                      },
                      children: (_query) => (() => {
                        var _el$117 = _tmpl$33();
                        web.insert(_el$117, web.createComponent(solidJs.Show, {
                          get when() {
                            return record().count > 0;
                          },
                          get fallback() {
                            return (() => {
                              var _el$127 = _tmpl$10();
                              web.insert(_el$127, (() => {
                                var _c$10 = web.memo(() => !!!record().local);
                                return () => _c$10() ? "本地记录暂时不可用" : web.memo(() => filter() === "unknown")() ? "没有待核对的调用" : day() ? "这天没有调用记录" : "这里还没有调用记录";
                              })());
                              return _el$127;
                            })();
                          },
                          get children() {
                            return [web.createComponent(solidJs.Index, {
                              get each() {
                                return record().rows;
                              },
                              children: (item) => (() => {
                                var _el$128 = _tmpl$35(), _el$129 = _el$128.firstChild, _el$130 = _el$129.firstChild, _el$131 = _el$130.nextSibling, _el$132 = _el$129.nextSibling, _el$133 = _el$132.firstChild, _el$134 = _el$133.nextSibling, _el$135 = _el$134.firstChild;
                                web.addEventListener(_el$128, "click", () => setExpanded(expanded() === item().id ? void 0 : item().id));
                                web.insert(_el$130, () => item().model || "未知模型");
                                web.insert(_el$131, () => latest(item()), null);
                                web.insert(_el$131, web.createComponent(Icon, {
                                  name: "down"
                                }), null);
                                web.insert(_el$133, () => stamp$1(item().time, true), null);
                                web.insert(_el$133, () => item().compact ? " · 压缩" : "", null);
                                web.insert(_el$134, () => formatCount(item().input + item().output + item().read + item().write), _el$135);
                                web.insert(_el$128, web.createComponent(solidJs.Show, {
                                  get when() {
                                    return expanded() === item().id;
                                  },
                                  get children() {
                                    var _el$136 = _tmpl$34(), _el$137 = _el$136.firstChild;
                                    _el$137.firstChild;
                                    var _el$139 = _el$137.nextSibling;
                                    _el$139.firstChild;
                                    var _el$141 = _el$139.nextSibling;
                                    _el$141.firstChild;
                                    var _el$143 = _el$141.nextSibling;
                                    _el$143.firstChild;
                                    var _el$145 = _el$143.nextSibling, _el$146 = _el$145.firstChild;
                                    web.insert(_el$137, () => formatCount(item().input), null);
                                    web.insert(_el$139, () => formatCount(item().output), null);
                                    web.insert(_el$141, () => formatCount(item().read), null);
                                    web.insert(_el$143, () => formatCount(item().write), null);
                                    web.insert(_el$145, (() => {
                                      var _c$11 = web.memo(() => item().usd != null);
                                      return () => _c$11() ? "本地记录" : item().cny != null ? "账单扣款" : "未找到唯一账单";
                                    })(), _el$146);
                                    web.insert(_el$145, () => latest(item(), true), null);
                                    return _el$136;
                                  }
                                }), null);
                                web.effect((_p$) => {
                                  var _v$27 = !ready(), _v$28 = expanded() === item().id;
                                  _v$27 !== _p$.e && (_el$128.disabled = _p$.e = _v$27);
                                  _v$28 !== _p$.t && web.setAttribute(_el$128, "aria-expanded", _p$.t = _v$28);
                                  return _p$;
                                }, {
                                  e: void 0,
                                  t: void 0
                                });
                                return _el$128;
                              })()
                            }), (() => {
                              var _el$118 = _tmpl$32(), _el$119 = _el$118.firstChild, _el$120 = _el$119.nextSibling, _el$121 = _el$120.firstChild, _el$124 = _el$121.nextSibling, _el$122 = _el$124.nextSibling, _el$125 = _el$122.nextSibling;
                              _el$125.nextSibling;
                              var _el$126 = _el$120.nextSibling;
                              web.addEventListener(_el$119, "click", () => setPage(record().page - 1));
                              web.insert(_el$119, web.createComponent(Icon, {
                                name: "left"
                              }));
                              web.insert(_el$120, () => record().count, _el$124);
                              web.insert(_el$120, () => record().page + 1, _el$125);
                              web.insert(_el$120, () => Math.ceil(record().count / 5), null);
                              web.addEventListener(_el$126, "click", () => setPage(record().page + 1));
                              web.insert(_el$126, web.createComponent(Icon, {
                                name: "right"
                              }));
                              web.effect((_p$) => {
                                var _v$25 = !ready() || record().page === 0, _v$26 = !ready() || (record().page + 1) * 5 >= record().count;
                                _v$25 !== _p$.e && (_el$119.disabled = _p$.e = _v$25);
                                _v$26 !== _p$.t && (_el$126.disabled = _p$.t = _v$26);
                                return _p$;
                              }, {
                                e: void 0,
                                t: void 0
                              });
                              return _el$118;
                            })()];
                          }
                        }));
                        return _el$117;
                      })()
                    });
                  }
                }));
                web.effect(() => web.setAttribute(_el$70, "aria-busy", !ready()));
                return _el$64;
              }
            }), null);
            web.insert(_el$33, web.createComponent(solidJs.Show, {
              get when() {
                return tab() === "设置";
              },
              get children() {
                var _el$71 = _tmpl$25(), _el$72 = _el$71.firstChild, _el$73 = _el$72.firstChild, _el$74 = _el$73.firstChild, _el$75 = _el$73.nextSibling, _el$76 = _el$75.nextSibling, _el$77 = _el$76.firstChild, _el$78 = _el$77.firstChild, _el$79 = _el$78.nextSibling, _el$80 = _el$77.nextSibling, _el$83 = _el$72.nextSibling;
                _el$83.firstChild;
                var _el$85 = _el$83.nextSibling, _el$86 = _el$85.firstChild, _el$87 = _el$86.nextSibling;
                web.insert(_el$73, web.createComponent(Mark, {
                  name: "date"
                }), _el$74);
                web.addEventListener(_el$76, "submit", (e) => {
                  e.preventDefault();
                  void saveBudget(false);
                });
                web.addEventListener(_el$79, "input", (e) => {
                  setDraft(e.currentTarget.value);
                  setBudgetError("");
                  setNotice("");
                });
                web.insert(_el$76, web.createComponent(solidJs.Show, {
                  get when() {
                    return record().budget != null;
                  },
                  get children() {
                    var _el$81 = _tmpl$15();
                    web.addEventListener(_el$81, "click", () => void saveBudget(true));
                    return _el$81;
                  }
                }), null);
                web.insert(_el$72, web.createComponent(solidJs.Show, {
                  get when() {
                    return budgetError() || notice();
                  },
                  get children() {
                    var _el$82 = _tmpl$16();
                    web.insert(_el$82, () => budgetError() || notice());
                    web.effect(() => web.setAttribute(_el$82, "role", budgetError() ? "alert" : "status"));
                    return _el$82;
                  }
                }), null);
                web.insert(_el$83, web.createComponent(ctx.ui.Switch, {
                  label: "隐藏最近一笔",
                  hideLabel: true,
                  get checked() {
                    return record().compact;
                  },
                  onChange: (value) => {
                    void bridge.compact(value).then(() => load?.()).catch(() => error("显示设置未保存"));
                  }
                }), null);
                web.insert(_el$86, web.createComponent(Mark, {
                  name: "wallet"
                }), null);
                web.insert(_el$86, (() => {
                  var _c$8 = web.memo(() => !!record().enabled);
                  return () => _c$8() ? "api.foo" : record().provider || "当前服务商";
                })(), null);
                web.insert(_el$87, (() => {
                  var _c$9 = web.memo(() => !!!record().enabled);
                  return () => _c$9() ? "当前服务商未配置可用的 api.foo 密钥。" : web.memo(() => record().account === "key")() ? "钱包余额由当前密钥直接同步。" : record().account === "manual" ? "正在使用手动连接的账户。" : "可在密钥高级设置中开启「允许查询用户额度」，或手动连接账户。";
                })());
                web.insert(_el$85, web.createComponent(solidJs.Show, {
                  get when() {
                    return record().enabled;
                  },
                  get children() {
                    return [(() => {
                      var _el$88 = _tmpl$17(), _el$89 = _el$88.firstChild, _el$90 = _el$89.nextSibling;
                      web.insert(_el$90, () => money(record().wallet, "¥", true));
                      return _el$88;
                    })(), (() => {
                      var _el$91 = _tmpl$18(), _el$92 = _el$91.firstChild, _el$93 = _el$92.nextSibling;
                      web.insert(_el$93, (() => {
                        var _c$0 = web.memo(() => record().keyRemaining != null);
                        return () => _c$0() ? money(record().keyRemaining) : record().keySpent != null && record().keyLimit == null ? "无单独上限" : "—";
                      })());
                      return _el$91;
                    })(), web.createComponent(solidJs.Show, {
                      get when() {
                        return record().keyLimit != null;
                      },
                      get children() {
                        var _el$94 = _tmpl$19(), _el$95 = _el$94.firstChild, _el$96 = _el$95.nextSibling;
                        web.insert(_el$96, () => money(record().keyLimit));
                        return _el$94;
                      }
                    }), (() => {
                      var _el$97 = _tmpl$20(), _el$98 = _el$97.firstChild, _el$99 = _el$98.nextSibling;
                      web.insert(_el$99, () => stamp$1(record().walletStatus.at));
                      return _el$97;
                    })(), (() => {
                      var _el$100 = _tmpl$21(), _el$101 = _el$100.firstChild, _el$102 = _el$101.nextSibling;
                      web.insert(_el$102, () => stamp$1(record().charges.at));
                      return _el$100;
                    })(), (() => {
                      var _el$103 = _tmpl$22();
                      _el$103.firstChild;
                      web.addEventListener(_el$103, "click", () => void ctx.system.openExternal("https://api.foo/profile"));
                      web.insert(_el$103, web.createComponent(Icon, {
                        name: "external"
                      }), null);
                      return _el$103;
                    })(), web.createComponent(solidJs.Show, {
                      get when() {
                        return record().account !== "key";
                      },
                      get children() {
                        var _el$105 = _tmpl$23();
                        web.addEventListener(_el$105, "click", () => {
                          const provider = record().provider;
                          props.input.close();
                          void connect(provider);
                        });
                        web.insert(_el$105, () => record().bound ? "重新连接账户" : "手动连接账户");
                        return _el$105;
                      }
                    })];
                  }
                }), null);
                web.insert(_el$85, web.createComponent(solidJs.Show, {
                  get when() {
                    return record().bound;
                  },
                  get children() {
                    var _el$106 = _tmpl$24();
                    web.addEventListener(_el$106, "click", () => void disconnect());
                    return _el$106;
                  }
                }), null);
                web.effect(() => _el$80.disabled = saving());
                web.effect(() => _el$79.value = draft() ?? String(record().budget ?? ""));
                return _el$71;
              }
            }), null);
            return _el$33;
          })(), (() => {
            var _el$107 = _tmpl$28(), _el$108 = _el$107.firstChild;
            _el$108.firstChild;
            web.insert(_el$108, (() => {
              var _c$1 = web.memo(() => !!fault());
              return () => _c$1() ? "刷新失败 · 已保留上次读数" : flash() || syncStatus(record());
            })(), null);
            web.insert(_el$107, web.createComponent(solidJs.Show, {
              get when() {
                return web.memo(() => !!(record().enabled && record().local))() && tab() !== "设置";
              },
              get children() {
                var _el$110 = _tmpl$27(), _el$111 = _el$110.firstChild, _el$113 = _el$111.nextSibling;
                _el$113.nextSibling;
                web.insert(_el$110, () => record().project.ledgerCalls, _el$111);
                web.insert(_el$110, () => record().project.calls, _el$113);
                return _el$110;
              }
            }), null);
            web.effect(() => _el$107.classList.toggle("sq-problem", !!(fault() || !record().local || [record().charges, record().usage, record().walletStatus].some((s) => s.error !== "none"))));
            return _el$107;
          })()]
        }), _el$30);
        web.addEventListener(_el$30, "keydown", moveTab);
        web.insert(_el$30, web.createComponent(solidJs.For, {
          each: tabs,
          children: (name) => (() => {
            var _el$147 = _tmpl$36(), _el$148 = _el$147.firstChild;
            web.addEventListener(_el$147, "click", () => setTab(name));
            web.insert(_el$147, web.createComponent(Icon, {
              get name() {
                return tabIcons[name];
              }
            }), _el$148);
            web.insert(_el$148, name);
            web.effect(() => web.setAttribute(_el$147, "aria-pressed", tab() === name));
            return _el$147;
          })()
        }), null);
        web.effect((_p$) => {
          var _v$11 = forward() ? "yes" : "no", _v$12 = project(), _v$13 = syncing(), _v$14 = !!syncing(), _v$15 = currentTab();
          _v$11 !== _p$.e && web.setAttribute(_el$25, "data-forward", _p$.e = _v$11);
          _v$12 !== _p$.t && web.setAttribute(_el$27, "title", _p$.t = _v$12);
          _v$13 !== _p$.a && (_el$29.disabled = _p$.a = _v$13);
          _v$14 !== _p$.o && _el$29.classList.toggle("sq-spin", _p$.o = _v$14);
          _v$15 !== _p$.i && web.setStyleProperty(_el$30, "--tab", _p$.i = _v$15);
          return _p$;
        }, {
          e: void 0,
          t: void 0,
          a: void 0,
          o: void 0,
          i: void 0
        });
        return _el$25;
      })();
    }
    ctx.add(gui$1.ComposerPill, {
      id: "api-usage",
      show(input) {
        if (!input.session.server.builtin || input.session.id !== scope()?.session) return;
        const data = current();
        if (!data) return {
          label: fault() ? "额度读取失败" : "读取费用…",
          title,
          icon: ctx.icons.balance
        };
        const problem = fault() || !data.local || [data.usage, data.charges, data.walletStatus].some((feed2) => feed2.error !== "none");
        const alert = data.budget != null && data.project.cny >= data.budget * 0.85;
        const over = data.budget != null && data.project.cny >= data.budget;
        const prefix = problem ? "缓存 · " : over ? "预算已达 · " : "";
        return {
          label: prefix + label(data),
          title,
          icon: ctx.icons.balance,
          tone: over || data.wallet != null && data.wallet <= 0 ? "danger" : problem || alert ? "warning" : "success"
        };
      },
      menu: (input) => web.createComponent(Panel, {
        input
      })
    });
  }
});
exports.default = gui;
