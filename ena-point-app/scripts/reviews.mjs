// Pulls public store ratings and the last 12 months of 1 and 2 star reviews for the apps in
// apps.json, tags each review by cause, and writes them to a CSV without reviewer names.
//   cd ena-point-app/scripts && npm install && node reviews.mjs [output.csv]
// Behind a proxy, add NODE_USE_ENV_PROXY=1. The person runs this; the Researcher only reads the CSV.
import fs from "node:fs";
import play from "google-play-scraper";

const apps = JSON.parse(fs.readFileSync(new URL("./apps.json", import.meta.url)));
const out = process.argv[2] || "reviews.csv";
const since = new Date(Date.now() - 365 * 86400_000);
const within = (promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("timed out")), 15_000))]);

// Keyword groups. One review can fall in several; short insults fall in none, so counts are a floor.
const CAUSES = {
  "paid, no token or credit": /(paid|pay(ment|ing)?|bought|buy|purchas\w+|debit\w*|deduct\w*|charged|transfer\w*|sent money|money sent|fund(ed)?|deposit\w*|recharg\w+|credited|transaction).{0,140}(no token|(not|never|n.?t|no|without|yet to|refus\w+|fail\w*|still)\b.{0,45}\b(token|units?|credit\w*|value|receiv\w+|reflect\w*|deliver\w*|generat\w+|refund\w*|given?|gave|load\w*))|(no|without|n.?t (get|got|receive|give|gave|generate|send|sent)|yet to (get|receive)|not (received|gotten|get|got|generated)|waiting for).{0,25}\b(token|units?)\b|token (is |was )?not generat|money.{0,25}(stuck|hang\w*|gone|disappear\w*|trapped)|(want|give|need|get) (back )?my (money|refund)|refund (me|my)|vending failed|scam\w* me|did(n.?t| not) reflect/,
  "app down or cannot log in": /maintenance|not (working|opening|loading)|(does|do|did|is|has|have|can|could)(n.?t| ?not) (even )?(open|work\w*|load|log ?in|login|sign|register|access|reset|been working)|server|crash\w*|unable to (log|login|sign|open|access|register|verify|reset)|log ?in|otp|verification code|down ?time|always down|is down|network (issue|error|problem|fail\w*)|poor network|bad network|something went wrong|refused to open|error/,
  "support never answers": /(customer|support|whats ?app|call\w*|chat|email|agent|contact|complain\w*|help).{0,90}(no response|not respon\w+|(n.?t|not|never|no one|nobody|refus\w+|without).{0,20}(respon\w+|repl\w+|pick\w*|answer\w*|resol\w+|connect\w*|work\w*|available|going)|poor|useless|terrible|bad|worst|zero|non.?existent|rubbish|hanging up|unresponsive|not reliable|inactive|0%)|(poor|bad|terrible|worst|zero|no|useless|horrible) (customer|support)|(no|zero) response|one year to respond|(n.?t|never|not) (respond|reply|pick)/,
  "token hours or days late": /(token|unit|light|credit\w*|money|power|vend\w*|reflect\w*|recharge\w*|payment|transaction|paid|bought|purchas\w+).{0,120}(\b\d+ ?(hours?|hrs?|days?|weeks?)|hours|days|since (yesterday|last|morning|two|\w+day)|delay\w*|too long|forever|a whole day)|(takes?|took|wait\w*) .{0,15}(hours|days|long)|since (yesterday|\w+day|last week).{0,80}(token|unit|money|credit)|\bdelay\w*/,
  "money trapped in wallet": /wallet|(money|balance|fund\w*).{0,50}(in|on) (the|this|ur|your|my)? ?(app|account|dashboard)|withdraw\w*/,
  "fees or tariff unclear": /\bfees?\b|commission|service charge|charges\b|unnecessary charg|extra charg|too expensive|low units|tariff|\bdebts?\b|charge.{0,20}(₦|n|#)?\d+|transparent pric/,
};

const rows = [];
const seen = new Set();
const totals = {};
function add(app, store, when, stars, text) {
  const date = new Date(when);
  if (date < since) return;
  totals[app] ??= { all: 0, low: 0 };
  totals[app].all++;
  if (stars > 2) return;
  totals[app].low++;
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const key = [app, store, date.toISOString().slice(0, 10), clean].join("|");
  if (seen.has(key)) return;
  seen.add(key);
  const causes = Object.keys(CAUSES).filter((c) => CAUSES[c].test(clean.toLowerCase()));
  rows.push({ app, store, date: date.toISOString().slice(0, 10), stars, causes, text: clean });
}

async function google({ name, play: appId }) {
  if (!appId) return;
  const a = await within(play.app({ appId, country: "ng", lang: "en" }));
  console.log(`${name} | Play | ${a.score?.toFixed(2) ?? "-"} (${a.ratings ?? 0}) | ${a.installs} | updated ${new Date(a.updated).toISOString().slice(0, 10)}`);
  let next;
  for (let page = 0; page < 40; page++) {
    const r = await within(play.reviews({ appId, country: "ng", lang: "en", sort: play.sort.NEWEST, num: 150, paginate: true, nextPaginationToken: next }));
    for (const x of r.data) add(name, "Play", x.date, x.score, x.text);
    next = r.nextPaginationToken;
    if (!next || !r.data.length || new Date(r.data.at(-1).date) < since) break;
  }
}

async function apple({ name, ios }) {
  if (!ios) return;
  const get = async (url) => (await fetch(url, { signal: AbortSignal.timeout(15_000) })).json();
  const [a] = (await get(`https://itunes.apple.com/lookup?id=${ios}&country=ng`)).results;
  if (a) console.log(`${name} | App Store NG | ${a.averageUserRating?.toFixed(2)} (${a.userRatingCount}) | - | updated ${a.currentVersionReleaseDate.slice(0, 10)}`);
  for (let page = 1; page <= 10; page++) {
    const feed = await get(`https://itunes.apple.com/ng/rss/customerreviews/page=${page}/id=${ios}/sortby=mostrecent/json`);
    const entries = [feed.feed?.entry ?? []].flat().filter((e) => e["im:rating"]);
    if (!entries.length) break;
    for (const e of entries) add(name, "App Store", e.updated.label, Number(e["im:rating"].label), `${e.title.label}. ${e.content.label}`);
  }
}

await Promise.all(apps.flatMap((app) => [google, apple].map((pull) => pull(app).catch((e) => console.error(`! ${app.name} ${pull.name}: ${e.message}`)))));

// A leading apostrophe stops a review that starts with = + - @ from running as a spreadsheet formula.
const cell = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
fs.writeFileSync(out, ["app,store,date,stars,causes,text", ...rows.map((r) => [r.app, r.store, r.date, r.stars, r.causes.join("; "), r.text].map(cell).join(","))].join("\n") + "\n");
console.log(`\n${rows.length} low-star reviews of ${Object.values(totals).reduce((n, t) => n + t.all, 0)} in the last 12 months -> ${out}`);
for (const cause of Object.keys(CAUSES)) {
  const by = {};
  for (const r of rows) if (r.causes.includes(cause)) by[r.app] = (by[r.app] || 0) + 1;
  console.log(`${Object.values(by).reduce((a, b) => a + b, 0)} | ${cause} | ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
console.log(`${rows.filter((r) => !r.causes.length).length} | no clear cause`);
process.exit(0);
