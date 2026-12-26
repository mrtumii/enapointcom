// Opens a copy of the website as a customer would and says what is wrong with it. It never buys anything.
//   node scripts/check-live.mjs https://www.enapoint.com [commit it should be running]
// With a commit, it first waits for Netlify to publish that commit (public/version.txt).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const LIVE = "https://www.enapoint.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function checkSite(base, { live = base === LIVE, commit = "", waitMs = 10 * 60_000, everyMs = 15_000, retryMs = 5_000 } = {}) {
  const problems = [];
  // Three tries, so one lost request on the way isn't reported as a broken site.
  const get = async (url) => {
    let last;
    for (let i = 0; i < 3; i++) {
      if (i) await sleep(retryMs);
      try {
        const res = await fetch(base + url, { signal: AbortSignal.timeout(20_000) });
        last = { status: res.status, text: await res.text() };
        if (res.status < 500) return last;
      } catch (e) { last = { status: 0, text: String(e.cause?.code ?? e.name) }; }
    }
    return last;
  };
  const json = async (url) => {
    const { status, text } = await get(url);
    try { if (status === 200) return JSON.parse(text); } catch { /* reported below */ }
    problems.push(`${url} doesn't answer properly (${status || text})`);
    return null;
  };

  if (commit) {
    const until = Date.now() + waitMs;
    let seen;
    for (;;) {
      seen = (await get("/version.txt")).text.trim();
      if (seen === commit || Date.now() >= until) break;
      await sleep(everyMs);
    }
    if (seen !== commit) {
      problems.push(`The site isn't running the newest version (${commit.slice(0, 7)}); it says ${/^[0-9a-f]{40}$/.test(seen) ? seen.slice(0, 7) : "nothing"}. Netlify's build may have failed, or an older version was published by hand`);
    }
  }

  const pages = fs.readdirSync(path.join(root, "public"), { recursive: true })
    .map((f) => `/${f.replaceAll(path.sep, "/")}`).filter((f) => f.endsWith(".html") && !f.endsWith("404.html"));
  const files = new Set();
  // Just after Netlify publishes, some files can answer 404 for a few seconds more than /version.txt does.
  const visit = async (list, patience = commit ? 4 : 0) => {
    const todo = [...list], missing = [];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let url; (url = todo.shift()); ) {
        const { status, text } = await get(url);
        if (status === 404 && patience) missing.push(url);
        else if (status !== 200) problems.push(`${url} doesn't open (${status || text})`);
        else if (url.endsWith(".html")) for (const m of text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) files.add(m[1]);
      }
    }));
    if (missing.length) {
      await sleep(everyMs);
      await visit(missing, patience - 1);
    }
  };
  await visit(pages);
  await visit(files);

  const shop = await json("/api/shop");
  if (shop) {
    const wanted = JSON.parse(fs.readFileSync(path.join(root, "netlify/lib/shop.json"), "utf8")).products;
    const shown = new Map((shop.products ?? []).map((p) => [p.id, p.priceNgn]));
    for (const p of wanted) {
      if (!shown.has(p.id)) problems.push(`The shop is missing ${p.id}`);
      else if (shown.get(p.id) !== p.priceNgn) problems.push(`${p.id} shows ₦${shown.get(p.id)} instead of ₦${p.priceNgn}`);
    }
    for (const [currency, name] of [["NGN", "naira"], ["USD", "dollars"]]) {
      if (live && !shop.providers?.[currency]) problems.push(`The shop can't take ${name}: no usable payment key in Netlify`);
    }
    if (live && shop.testMode) problems.push("The live shop is on a test payment key, so orders aren't paid with real money");
    if (!live && shop.checkout && !shop.testMode) problems.push("This test copy can charge real cards");
  }
  const status = await json("/api/status");
  for (const c of status?.checks ?? []) if (c.state !== "operational") problems.push(`${c.name}: ${c.detail}`);
  if ((await get("/.env")).status !== 404) problems.push("/.env should not be reachable");
  return { problems, pages: pages.length, files: files.size };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [base = LIVE, commit = ""] = process.argv.slice(2);
  const { problems, pages, files } = await checkSite(base.replace(/\/$/, ""), { commit });
  const text = problems.length ? problems.map((p) => `- ${p}`).join("\n") : `${pages} pages, ${files} files, the shop's prices and the database look right. Payment keys are set; only a real purchase proves them.`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${base}\n\n${text}\n`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `report<<END_OF_REPORT\n${text}\nEND_OF_REPORT\n`);
  process.exitCode = problems.length ? 1 : 0;
}
