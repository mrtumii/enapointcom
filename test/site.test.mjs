// The public pages: what they promise to people and to search engines.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const shop = JSON.parse(fs.readFileSync(path.join(root, "netlify/lib/shop.json"), "utf8"));
const settings = JSON.parse(fs.readFileSync(path.join(root, "site/settings.json"), "utf8"));
const OFF = { sellsUnits: false, sellsDisco: false, appStoreUrl: "" };

function build(values) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "ena-site-"));
  execFileSync(process.execPath, [path.join(root, "site/build.mjs")], { env: { ...process.env, ENA_SITE_OUT: out, ENA_SITE_SETTINGS: JSON.stringify(values) } });
  const files = fs.readdirSync(out, { recursive: true }).filter((f) => f.endsWith(".html"));
  return Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(out, f), "utf8")]));
}
const title = (html) => html.match(/<title>([^<]*)/)[1];
const description = (html) => html.match(/name="description" content="([^"]*)/)[1];
const data = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1])["@graph"]);
const off = build(OFF);

test("the pages in public/ are the ones site/build.mjs makes", () => {
  for (const [file, html] of Object.entries(build(settings))) {
    assert.equal(fs.readFileSync(path.join(root, "public", file), "utf8"), html, `${file}: run node site/build.mjs`);
  }
});

test("while units aren't on sale, no title, description or link offers them", () => {
  for (const [file, html] of Object.entries(off)) {
    assert.doesNotMatch(title(html) + description(html), /buy (prepaid |electricity |units|tokens)|top.?up|recharge[rz] votre|crédit d'électricité|اشحن|وحدات كهرباء/i, file);
    // The home page has one button and one list of services that ena.js shows only when the server sells units.
    assert.doesNotMatch(html.replace(/<a [^>]*data-units-cta hidden>/, "").replace(/<nav class="sell"[^>]* hidden>[\s\S]*?<\/nav>/, ""), /href="[^"]*\/meter#topup"/, file);
  }
});

test("the titles change once units or Disco tokens are on sale", () => {
  const units = build({ ...OFF, sellsUnits: true });
  const disco = build({ ...OFF, sellsDisco: true });
  for (const dir of ["", "fr/", "ar/"]) {
    const all = [off, units, disco].map((s) => title(s[`${dir}meter.html`]));
    assert.equal(new Set(all).size, 3, all.join(" / "));
    assert.match(units[`${dir}index.html`], /class="link buy" data-buy-link href="[^"]*\/meter#topup"/);
  }
  assert.match(title(disco["meter.html"]), /Electricity Tokens/);
  assert.doesNotMatch(disco["meter.html"], /goes straight to your ENA meter/);
});

test("every page has its own title and description", () => {
  const pages = Object.entries(off).filter(([, h]) => !h.includes('content="noindex"'));
  assert.equal(new Set(pages.map(([, h]) => title(h))).size, pages.length);
  assert.equal(new Set(pages.map(([, h]) => description(h))).size, pages.length);
  for (const [file, h] of pages) assert.ok(description(h).length <= 200, `${file}: description too long`);
});

test("the app is on every page, with a download link only once it is on the App Store", () => {
  const url = "https://apps.apple.com/app/id1234567890";
  const out = build({ ...OFF, appStoreUrl: url });
  for (const [file, html] of Object.entries(off)) {
    assert.doesNotMatch(html, /apps\.apple\.com|apple-itunes-app|MobileApplication/, file);
    if (html.includes('content="noindex"') || file === "app.html") continue;
    assert.match(html, /class="app-strip"/, file);
    assert.ok(out[file].includes(`href="${url}"`), file);
  }
  assert.match(out["app.html"], /content="app-id=1234567890"/);
  assert.doesNotMatch(out["app.html"], /Coming to the App Store/);
});

test("the shop's prices for search engines are the prices charged", () => {
  const list = data(off["shop.html"]).find((x) => x["@type"] === "ItemList").itemListElement;
  const buyable = shop.products.filter((p) => p.mode === "buy");
  assert.deepEqual(list.map((l) => [l.item.sku, l.item.offers.price]), buyable.map((p) => [p.sku, p.priceNgn]));
  assert.ok(data(off["index.html"]).some((x) => x["@type"] === "Organization"));
});

test("ENA meters can be found and asked for from every page people start on", () => {
  for (const dir of ["", "fr/", "ar/"]) {
    const link = new RegExp(`href="${dir ? `/${dir}` : "/"}meter#buy"`);
    for (const page of ["index", "meter", "products", "contact"]) assert.match(off[`${dir}${page}.html`], link, dir + page);
    for (const page of ["meter", "products"]) assert.equal(off[`${dir}${page}.html`].match(/class="card product-card meter-card"/g)?.length, 2, dir + page);
    assert.match(off[`${dir}meter.html`], /id="buy"/);
  }
  assert.match(off["shop.html"], /meter-card/);
});

test("the electricity companies are listed as coming soon until tokens are on sale", () => {
  const names = [...fs.readFileSync(path.join(root, "netlify/lib/disco.mts"), "utf8").matchAll(/^ {2}\{ id: "[^"]+", name: "([^"]+)" \}/gm)].map((m) => m[1]);
  const disco = build({ ...OFF, sellsDisco: true });
  const soon = { "": "Coming soon", "fr/": "Bientôt disponible", "ar/": "قريبًا" };
  assert.equal(names.length, 12);
  // Aba and Kano aren't sold until a real purchase has worked, so the page doesn't offer them then either.
  for (const n of ["Aba Power", "Kano Electric (KEDCO)"]) assert.ok(!disco["meter.html"].includes(`>${n}<`), n);
  assert.match(disco["index.html"], /for 10 electricity companies/);
  for (const [dir, words] of Object.entries(soon)) {
    for (const n of names) assert.ok(off[`${dir}meter.html`].includes(`>${n}<`), dir + n);
    for (const page of ["index", "meter"]) {
      assert.ok(off[`${dir}${page}.html`].includes(`<span class="tag warn">${words}</span>`), dir + page);
      assert.ok(!disco[`${dir}${page}.html`].includes(`<span class="tag warn">${words}</span>`), dir + page);
    }
  }
});

test("one page sells electricity and every bill, and search engines see it only once it does", () => {
  const disco = build({ ...OFF, sellsDisco: true });
  assert.match(off["bills.html"], /content="noindex"/);
  assert.doesNotMatch(disco["bills.html"], /content="noindex"/);
  assert.match(title(disco["bills.html"]), /Electricity Tokens, Airtime/);
  assert.match(off["bills.html"], /<form class="card raised" data-topup>/);
  for (const dir of ["", "fr/", "ar/"]) {
    const kinds = [...off[`${dir}index.html`].matchAll(/data-sell-kind="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(kinds, ["electricity", "airtime", "data", "tv", "internet", "exam"]);
    assert.match(off[`${dir}index.html`], /data-sell [^>]*hidden/);
  }
});
