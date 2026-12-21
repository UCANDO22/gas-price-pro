// Fetches the CityNews Toronto & GTA gas price page and writes data/prices.json.
// Also keeps data/history.json, a growing record of every daily price ever seen.
// No dependencies: run with `node scripts/update.mjs` (Node 20+).
// Pass a local HTML file path as the first argument to parse that instead (for testing).
import { readFile, writeFile } from "node:fs/promises";

const PAGE = "https://toronto.citynews.ca/toronto-gta-gas-prices/";
const API = "https://toronto.citynews.ca/wp-json/wp/v2/pages?slug=toronto-gta-gas-prices&_fields=content,modified";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];

const decode = s => s.replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "'").replace(/&#8211;|&ndash;/g, "-").replace(/&#036;/g, "$");
const text = html => decode(html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const pad = n => String(n).padStart(2, "0");
const monthIdx = name => MONTHS.findIndex(m => m.startsWith(name.toLowerCase().slice(0, 3)));

function parseDate(s) { // "December 1, 2026" -> "2026-12-01"
  const m = s.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (!m || monthIdx(m[1]) < 0) return null;
  return `${m[3]}-${pad(monthIdx(m[1]) + 1)}-${pad(+m[2])}`;
}
function parseMonth(s) { // "October, 2026" / "Dec 2025" -> "2026-10"
  const m = s.match(/^\s*([A-Za-z]{3,9})\.?,?\s+(\d{4})\s*$/);
  if (!m || monthIdx(m[1]) < 0) return null;
  return `${m[2]}-${pad(monthIdx(m[1]) + 1)}`;
}
const num = s => { const m = String(s).match(/[-+]?\d+(?:\.\d+)?/); return m ? +m[0] : null; };

export function parseForecast(html) {
  const box = html.match(/<div[^>]*id=["']gas_price_latest_container["'][\s\S]*?<\/div>\s*<\/div>\s*<\/div>/i);
  const src = box ? box[0] : html;
  const t = text(src);
  const status = text((src.match(/class=["'][^"']*float-start[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) || [, ""])[1]);
  const sentence = (t.match(/En-Pro tells[\s\S]*?litre[^.]*\.?/i) || t.match(/[^.]*?\d{1,2}:\d{2}\s*[ap]\.?m[\s\S]*?cent\(s\)\/litre[^.]*\.?/i) || t.match(/En-Pro[\s\S]*?litre[^.]*\./i) || [t])[0].trim();
  const date = parseDate(sentence);
  const prices = [...sentence.matchAll(/(\d{2,3}\.\d)\s*cent/gi)].map(m => +m[1]);
  const price = prices.length ? prices[prices.length - 1] : null;
  let change = null;
  if (/unchanged|no change/i.test(sentence + " " + status)) change = 0;
  else {
    const c = sentence.match(/(\d+(?:\.\d)?)\s*cent\(s\)(?!\s*\/)/i) || status.match(/(\d+(?:\.\d)?)/);
    if (c) {
      const down = /decreas|drop|fall|down|lower|declin|dip/i.test(sentence + " " + status) || /^-/.test(status);
      change = (down ? -1 : 1) * +c[1];
    }
  }
  return { date, price, change, status: status || null, text: sentence };
}

export function parseTables(html) {
  const daily = [], monthly = [];
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => text(c[1]));
    if (cells.length < 3) continue;
    const d = parseDate(cells[0]);
    if (d) {
      const change = num(cells[1]), price = num(cells[2]);
      if (price && price > 50 && price < 400) daily.push({ date: d, change, price });
      continue;
    }
    const m = parseMonth(cells[0]);
    if (m) {
      const a = num(cells[1]), b = num(cells[2]);
      if (a && b) monthly.push({ month: m, high: Math.max(a, b), low: Math.min(a, b) });
    }
  }
  const byDate = new Map(daily.map(r => [r.date, r]));
  const byMonth = new Map(monthly.map(r => [r.month, r]));
  return {
    daily: [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)),
    monthly: [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month)),
  };
}

async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en-CA,en;q=0.9", Accept: "text/html,application/json;q=0.9,*/*;q=0.8" } });
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return r.text();
}

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return fallback; }
}

async function main() {
  const local = process.argv[2];
  let html = local ? await readFile(local, "utf8") : null;
  if (!html) {
    try { html = await get(PAGE); }
    catch (e) {
      console.warn("Page fetch failed, trying the WordPress API:", e.message);
      const j = JSON.parse(await get(API));
      html = j[0]?.content?.rendered || "";
    }
  }
  const forecast = parseForecast(html);
  const { daily, monthly } = parseTables(html);
  console.log("Forecast:", JSON.stringify(forecast));
  console.log(`Daily rows: ${daily.length}, monthly rows: ${monthly.length}`);
  if (!forecast.price || !forecast.date) throw new Error("Could not read the forecast price/date. The page layout may have changed.");
  if (forecast.change === null && daily[0]) forecast.change = +(forecast.price - daily[0].price).toFixed(1);

  const hist = await readJson("data/history.json", { daily: {}, monthly: {} });
  for (const r of daily) hist.daily[r.date] = r.price;
  for (const r of monthly) hist.monthly[r.month] = [r.high, r.low];
  hist.daily = Object.fromEntries(Object.entries(hist.daily).sort());
  hist.monthly = Object.fromEntries(Object.entries(hist.monthly).sort());

  const prev = await readJson("data/prices.json", {});
  const out = { source: PAGE, forecast, daily: daily.length ? daily : prev.daily || [], monthly: monthly.length ? monthly : prev.monthly || [] };
  const same = JSON.stringify({ ...prev, updated: undefined }) === JSON.stringify(out);
  out.updated = same && prev.updated ? prev.updated : new Date().toISOString();
  await writeFile("data/prices.json", JSON.stringify(out, null, 1) + "\n");
  await writeFile("data/history.json", JSON.stringify(hist, null, 1) + "\n");
  console.log(same ? "No change in the data." : "Data updated.");
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
