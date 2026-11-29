// Assembles the public pages from site/pages/*.html with one shared head, header and footer,
// so navigation, branding and office details are written once.
//   node site/build.mjs
// Each page file starts with a JSON header in an HTML comment:
//   <!--{"path":"/meter","title":"...","description":"...","nav":"meter","over":false,"scripts":["meter-live"]}-->
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pagesDir = path.join(root, "site", "pages");
const out = path.join(root, "public");
const V = "20261129";

const NAV = [
  ["energy", "/products", "Energy"],
  ["meter", "/meter", "Metering"],
  ["stations", "/grid", "Stations"],
  ["platform", "/platform", "Platform"],
  ["company", "/about", "Company"],
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function header(nav) {
  const links = NAV.map(([k, href, label]) => `<a href="${href}"${k === nav ? ' aria-current="page"' : ""}>${label}</a>`).join("");
  return `<header class="site-header">
  <div class="wrap bar-in">
    <a class="brand" href="/" aria-label="ENA Plus home"><img src="/assets/img/brand/ena-mark-sm.webp" alt="" width="26" height="27"><span>ENA <b>Plus</b></span></a>
    <nav class="site-nav" id="site-nav" aria-label="Main">${links}</nav>
    <div class="header-actions">
      <a class="link" href="/meter#topup">Buy units</a>
      <a class="btn" href="/contact?topic=sales">Get a quote</a>
      <button class="nav-toggle" data-nav-toggle type="button" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu"><span aria-hidden="true"></span></button>
    </div>
  </div>
</header>`;
}

export const FOOTER = `<footer class="site-footer">
  <div class="wrap">
    <div class="foot-top">
      <div>
        <a class="brand" href="/" aria-label="ENA Plus home"><img src="/assets/img/brand/ena-mark-sm.webp" alt="" width="26" height="27"><span>ENA <b>Plus</b></span></a>
        <p>Solar, storage, power conversion and prepaid metering, designed and sold as one system.</p>
      </div>
      <div class="foot-links">
        <div><h4>Energy</h4><ul>
          <li><a href="/products#solar">Solar</a></li><li><a href="/products#storage">Storage</a></li>
          <li><a href="/products#conversion">Inverters</a></li><li><a href="/products#portable">Portable power</a></li>
          <li><a href="/products#ev">EV charging</a></li></ul></div>
        <div><h4>Metering and stations</h4><ul>
          <li><a href="/meter#topup">Buy units</a></li><li><a href="/register">Register a meter</a></li>
          <li><a href="/meter#live">Check a meter</a></li><li><a href="/grid">Stations and mini-grids</a></li>
          <li><a href="/founding50">Founding 50</a></li></ul></div>
        <div><h4>Platform and company</h4><ul>
          <li><a href="/platform">ENA Control</a></li><li><a href="/platform#partners">Partners and API</a></li>
          <li><a href="/platform/mqtt">MQTT protocol</a></li><li><a href="/about">Company</a></li>
          <li><a href="/contact">Contact and help</a></li></ul></div>
      </div>
    </div>
    <div class="foot-offices">
      <div><span class="role">Headquarters</span><b>Ena Plus, Quincy</b>
        <address>1354 Hancock St, Suite 304<br>Quincy, MA 02169, United States<br><a href="tel:+15157239517">+1 515 723 9517</a></address></div>
      <div><span class="role">Franchise</span><b>Enapoint Nigeria, Abuja</b>
        <address>No. 641 Samuel Jereton Mariere Rd<br>Apo–Gudu, Eterna Station, Abuja<br><a href="tel:+2348179189600">+234 817 918 9600</a></address></div>
      <div><span class="role">Franchise</span><b>ENA Plus Doha</b>
        <address>Doha, Qatar<br>Gulf rooftop solar and storage<br><a href="mailto:info@enapoint.com">info@enapoint.com</a></address></div>
    </div>
    <div class="foot-base">
      <span>&copy; 2026 Ena Plus. Headquartered in Quincy, Massachusetts. Nigeria and Doha operate as ENA Plus franchises.</span>
      <nav aria-label="Legal"><a href="/contact#privacy">Privacy and data</a><a href="/contact#help">Help</a><a href="/dashboard">Staff console</a></nav>
    </div>
  </div>
</footer>`;

function layout(meta, body) {
  const url = `https://www.enapoint.com${meta.path === "/" ? "/" : meta.path}`;
  const scripts = ["ena", "site", ...(meta.scripts || [])].map((s) => `<script src="/assets/js/${s}.js?v=${V}"></script>`).join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<meta name="theme-color" content="#16181b">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://www.enapoint.com/assets/img/product/portable-hero.webp">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/icon-512.png" sizes="512x512" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/site.css?v=${V}">
${meta.noindex ? '<meta name="robots" content="noindex">\n' : ""}</head>
<body${meta.over ? ' class="over"' : ""}>
<a class="skip" href="#main">Skip to content</a>
${header(meta.nav)}
<main id="main">
${body.trim()}
</main>
${FOOTER}
${scripts}
</body>
</html>
`;
}

const built = [];
for (const file of fs.readdirSync(pagesDir).filter((f) => f.endsWith(".html")).sort()) {
  const src = fs.readFileSync(path.join(pagesDir, file), "utf8");
  const m = src.match(/^<!--(\{[\s\S]*?\})-->\s*/);
  if (!m) throw new Error(`${file}: missing JSON header`);
  const meta = JSON.parse(m[1]);
  const target = path.join(out, meta.file || (meta.path === "/" ? "index.html" : `${meta.path.slice(1)}.html`));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, layout(meta, src.slice(m[0].length)));
  built.push(path.relative(root, target));
}
console.log(`Built ${built.length} pages:\n  ${built.join("\n  ")}`);
