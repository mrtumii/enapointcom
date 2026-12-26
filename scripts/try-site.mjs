// The website on your own machine, with its real server code, to use and try to break.
//   node --no-warnings scripts/try-site.mjs [port]      then open http://localhost:4600
// Paystack, VTpass, email and the meters are stand-ins (test/support/setup.mjs), so no real key, money or
// meter is involved. The database lives in memory and starts empty each time.
//
// Not here, only in `npm test`: dollar payments through Stripe, and webhooks (late, twice or with a wrong signature).
//
// Paying opens a pretend payment page. To make something go wrong, open one of these, and again with the
// normal value to put it right:
//   /try/set?supplier=refused | timeout | delivered      what VTpass answers when the site buys
//   /try/set?paystack=down | up     /try/set?meters=down | up
//   /try/set?sell=units | disco | bills | products | none    what is switched on (bills only if this version sells them)
//   /try/retry                      does what the live site does every 2 minutes: tries waiting orders again,
//                                   and looks for payments nobody told it about (once an order is 3 minutes old)
//                                   (a lost answer is asked about after 10 seconds, a refused purchase after 2 minutes)
//   /try/log                        every call the site made to a supplier, without what was in it
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const { seed, server, shopIs } = await import("../ena-point-app/ios/test/server.mjs");
const { world } = await import("../test/support/setup.mjs");

const pages = path.resolve(import.meta.dirname, "../public");
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", webp: "image/webp", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml", woff2: "font/woff2", txt: "text/plain", xml: "text/xml" };
const PAY = "https://checkout.paystack.com/";
const SELL = {
  units: { units: true }, disco: { units: false, disco: true }, bills: { units: false, disco: true, bills: true },
  products: { units: false }, none: { units: false, paystack: true, off: true },
};
const sell = (what) => {
  shopIs(SELL[what]);
  if (SELL[what].off) delete process.env.PAYSTACK_SECRET_KEY;
};
const html = (res, body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><meta name=viewport content="width=device-width"><body style="font:17px sans-serif;margin:2rem">${body}`); };

async function control(url, res) {
  const [, , action, reference = ""] = url.pathname.split("/");
  if (action === "log") return html(res, `<h1>Calls</h1><ol>${world.calls.map((c) => `<li>${new URL(c.url).host}${new URL(c.url).pathname}`).join("")}</ol>`);
  if (action === "retry") {
    for (const job of ["payments-sweep", "units-retry", "disco-retry"]) await (await import(`../netlify/functions/${job}.mts`)).default();
    return html(res, "<h1>Tried again</h1>");
  }
  if (action === "set") {
    const q = Object.fromEntries(url.searchParams);
    const good = { supplier: ["refused", "timeout", "delivered"], paystack: ["down", "up"], meters: ["down", "up"], sell: Object.keys(SELL) };
    for (const [k, v] of Object.entries(q)) if (!good[k]?.includes(v)) { res.writeHead(400); return res.end(`Use one of: ${JSON.stringify(good)}`); }
    if (q.supplier) world.vtpass.answer = q.supplier;
    if (q.paystack) world.paystackDown = q.paystack === "down";
    if (q.meters) world.metersDown = q.meters === "down";
    if (q.sell) sell(q.sell);
    return html(res, `<h1>Set</h1><p>${JSON.stringify(q).replace(/[<&]/g, "")}</p>`);
  }
  const tx = action === "pay" && world.transactions[reference];
  if (!tx) { res.writeHead(404); return res.end("No such payment"); }
  // Paystack sends the customer to the address the site gave when it opened the payment.
  const asked = JSON.parse(world.calls.find((c) => c.url.endsWith("/transaction/initialize") && c.body.includes(`"${reference}"`)).body);
  const target = new URL(asked.callback_url);
  target.searchParams.set("reference", reference);
  const back = target.pathname + target.search;
  const as = url.searchParams.get("as");
  if (as) {
    tx.status = as === "success" ? "success" : "failed";
    res.writeHead(303, { location: back }); return res.end();
  }
  return html(res, `<h1>Pretend payment page</h1><p>${reference}: ₦${(tx.amount / 100).toLocaleString("en-NG")}</p>
    <p><a href="?as=success">Pay</a><p><a href="?as=failed">Card declined</a><p><a href="${back}">Leave without paying</a>`);
}

const site = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  try { decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end("Bad address"); } // an odd address must not stop this server
  if (url.pathname.startsWith("/try/")) return control(url, res).catch((e) => { res.writeHead(500); res.end(String(e)); });
  if (url.pathname.startsWith("/api/")) {
    const end = res.end.bind(res);
    res.end = (body) => end(typeof body === "string" ? body.replaceAll(PAY, `http://${req.headers.host}/try/pay/`) : body);
    return server.emit("request", req, res);
  }
  const asked = path.join(pages, path.normalize(decodeURIComponent(url.pathname)));
  const file = [asked, `${asked}.html`, path.join(asked, "index.html")].find((f) => f.startsWith(pages) && fs.existsSync(f) && fs.statSync(f).isFile());
  res.writeHead(file ? 200 : 404, { "content-type": TYPES[(file ?? ".html").split(".").pop()] ?? "application/octet-stream" });
  res.end(fs.readFileSync(file ?? path.join(pages, "404.html")));
});

sell("units");
await seed();
const port = Number(process.argv[2] ?? 4600);
site.listen(port, "localhost", () => console.log(`http://localhost:${site.address().port}`));
