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
const V = "20261222h";

// Languages. English lives at the root; French and Arabic get a path prefix.
// Translated page bodies live in site/pages/<lang>/ with the same file names.
const LANGS = [
  { code: "en", prefix: "", label: "English", short: "EN", og: "en_US" },
  { code: "fr", prefix: "/fr", label: "Français", short: "FR", og: "fr_FR" },
  { code: "ar", prefix: "/ar", label: "العربية", short: "عربي", og: "ar_AR", dir: "rtl" },
];

// Shared chrome, per language.
const T = {
  en: {
    nav: { energy: "Energy", meter: "Metering", stations: "Stations", platform: "Platform", company: "Company" },
    home: "ENA Plus home", buy: "Buy units", quote: "Get a quote", join: "Join the grid", fJoin: "Join the grid waitlist", menu: "Open menu", skip: "Skip to content", main: "Main",
    language: "Language", tagline: "Solar, storage, conversion and prepaid metering, designed and sold as one system.",
    fEnergy: "Energy", solar: "Solar", storage: "Storage", inverters: "Inverters", portable: "Portable power", ev: "EV charging",
    fMeter: "Metering", check: "Check a meter", register: "Register a meter", backend: "Meter backend", f50: "Founding 50",
    fCompany: "Company", stationsLink: "Stations and mini-grids", control: "ENA Control and API", about: "About Ena Plus",
    contact: "Contact", help: "Help",
    hq: "Headquarters · United States", ng: "Franchise · Nigeria", qa: "Franchise · Qatar", doha: "Doha, Qatar",
    copy: "A US brand headquartered in Quincy, Massachusetts. Nigeria and Doha operate as franchises.",
    legal: "Legal", privacy: "Privacy", api: "API", staff: "Staff console",
  },
  fr: {
    nav: { energy: "Énergie", meter: "Compteurs", stations: "Centrales", platform: "Plateforme", company: "Entreprise" },
    home: "Accueil ENA Plus", buy: "Acheter du crédit", quote: "Demander un devis", join: "Rejoindre le réseau", fJoin: "Liste d’attente du réseau", menu: "Ouvrir le menu", skip: "Aller au contenu", main: "Principal",
    language: "Langue", tagline: "Solaire, stockage, conversion et comptage prépayé, conçus et vendus comme un seul système.",
    fEnergy: "Énergie", solar: "Solaire", storage: "Stockage", inverters: "Onduleurs", portable: "Énergie portable", ev: "Recharge VE",
    fMeter: "Compteurs", check: "Consulter un compteur", register: "Enregistrer un compteur", backend: "Plateforme compteurs", f50: "Founding 50",
    fCompany: "Entreprise", stationsLink: "Centrales et mini-réseaux", control: "ENA Control et API", about: "À propos d’Ena Plus",
    contact: "Contact", help: "Aide",
    hq: "Siège · États-Unis", ng: "Franchise · Nigeria", qa: "Franchise · Qatar", doha: "Doha, Qatar",
    copy: "Une marque américaine dont le siège est à Quincy, Massachusetts. Le Nigeria et Doha sont exploités en franchise.",
    legal: "Mentions légales", privacy: "Confidentialité", api: "API", staff: "Console équipe",
  },
  ar: {
    nav: { energy: "الطاقة", meter: "العدادات", stations: "المحطات", platform: "المنصة", company: "الشركة" },
    home: "الصفحة الرئيسية لـ ENA Plus", buy: "شراء وحدات", quote: "اطلب عرض سعر", join: "انضم إلى الشبكة", fJoin: "قائمة انتظار الشبكة", menu: "فتح القائمة", skip: "انتقل إلى المحتوى", main: "الرئيسية",
    language: "اللغة", tagline: "الطاقة الشمسية والتخزين والتحويل والعدادات مسبقة الدفع، مصممة ومباعة كنظام واحد.",
    fEnergy: "الطاقة", solar: "الطاقة الشمسية", storage: "التخزين", inverters: "العاكسات", portable: "الطاقة المحمولة", ev: "شحن السيارات الكهربائية",
    fMeter: "العدادات", check: "الاستعلام عن عداد", register: "تسجيل عداد", backend: "منصة العدادات", f50: "Founding 50",
    fCompany: "الشركة", stationsLink: "المحطات والشبكات المصغّرة", control: "ENA Control والواجهة البرمجية", about: "عن Ena Plus",
    contact: "اتصل بنا", help: "المساعدة",
    hq: "المقر الرئيسي · الولايات المتحدة", ng: "امتياز · نيجيريا", qa: "امتياز · قطر", doha: "الدوحة، قطر",
    copy: "علامة أمريكية مقرها كوينسي، ماساتشوستس. تعمل نيجيريا والدوحة بنظام الامتياز.",
    legal: "قانوني", privacy: "الخصوصية", api: "API", staff: "لوحة الموظفين",
  },
};

const NAV = [
  ["energy", "/products"],
  ["meter", "/meter"],
  ["stations", "/grid"],
  ["platform", "/platform"],
  ["company", "/about"],
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// Paths that exist in every language. Links to anything else (Founding 50, partner
// docs, the staff console, payment pages) keep pointing at the English page.
const PAGE_FILES = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".html")).sort();
const readPage = (file) => {
  const src = fs.readFileSync(file, "utf8");
  const m = src.match(/^<!--(\{[\s\S]*?\})-->\s*/);
  if (!m) throw new Error(`${file}: missing JSON header`);
  return { meta: JSON.parse(m[1]), body: src.slice(m[0].length) };
};
// A page with "enOnly":true in its header is built in English only.
const PAGE_METAS = PAGE_FILES.map((f) => readPage(path.join(pagesDir, f)).meta);
const TRANSLATED = new Set(PAGE_METAS.filter((m) => m.path !== "/404" && !m.enOnly).map((m) => m.path));
const EN_ONLY = new Set(PAGE_METAS.filter((m) => m.enOnly).map((m) => m.path));

// "/meter#topup" -> "/fr/meter#topup" for pages that have a translation.
function localize(href, lang) {
  if (!lang.prefix || !href.startsWith("/") || href.startsWith("//")) return href;
  const m = href.match(/^([^?#]*)(.*)$/);
  const p = m[1] || "/";
  if (!TRANSLATED.has(p)) return href;
  return (p === "/" ? `${lang.prefix}/` : lang.prefix + p) + m[2];
}
const localizeHtml = (html, lang) =>
  html.replace(/\b(href|action)="(\/[^"]*)"/g, (_, attr, href) => `${attr}="${localize(href, lang)}"`);

const pageUrl = (p, lang) => (p === "/" || (lang.prefix && EN_ONLY.has(p)) ? `${lang.prefix}/` : lang.prefix + p);

function switcher(meta, lang, t) {
  const options = LANGS.map((l) => {
    const href = meta.path === "/404" ? `${l.prefix}/` : pageUrl(meta.path, l);
    return `<a href="${href}" hreflang="${l.code}" lang="${l.code}" data-set-lang="${l.code}"${l.code === lang.code ? ' aria-current="true"' : ""}>${l.label}</a>`;
  }).join("");
  return `<details class="lang-switch" data-lang-switch>
        <summary aria-label="${esc(t.language)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"/></svg><span>${lang.short}</span></summary>
        <div class="lang-menu">${options}</div>
      </details>`;
}

function header(meta, lang, t) {
  const L = (h) => localize(h, lang);
  const links = NAV.map(([k, href]) => `<a href="${L(href)}"${k === meta.nav ? ' aria-current="page"' : ""}>${t.nav[k]}</a>`).join("");
  return `<header class="site-header">
  <div class="wrap bar-in">
    <a class="brand" href="${L("/")}" aria-label="${esc(t.home)}"><img src="/assets/img/brand/ena-mark-sm.webp" alt="" width="26" height="27"><span>ENA <b>Plus</b></span></a>
    <nav class="site-nav" id="site-nav" aria-label="${esc(t.main)}">${links}<a class="nav-extra" href="${L("/meter#topup")}">${t.buy}</a><a class="nav-extra" href="${L("/contact?topic=sales")}">${t.quote}</a></nav>
    <div class="header-actions">
      ${switcher(meta, lang, t)}
      <a class="link buy" href="${L("/meter#topup")}">${t.buy}</a>
      <a class="link" href="${L("/contact?topic=sales")}">${t.quote}</a>
      <a class="btn join" href="${L("/join")}"${meta.nav === "join" ? ' aria-current="page"' : ""}>${t.join}</a>
      <button class="nav-toggle" data-nav-toggle type="button" aria-expanded="false" aria-controls="site-nav" aria-label="${esc(t.menu)}"><span aria-hidden="true"></span></button>
    </div>
  </div>
</header>`;
}

function footer(meta, lang, t) {
  const L = (h) => localize(h, lang);
  const langLinks = LANGS.map((l) => `<a href="${meta.path === "/404" ? `${l.prefix}/` : pageUrl(meta.path, l)}" hreflang="${l.code}" lang="${l.code}" data-set-lang="${l.code}">${l.label}</a>`).join("");
  return `<footer class="site-footer">
  <div class="wrap">
    <div class="foot-top">
      <div>
        <a class="brand" href="${L("/")}" aria-label="${esc(t.home)}"><img src="/assets/img/brand/ena-mark-sm.webp" alt="" width="26" height="27"><span>ENA <b>Plus</b></span></a>
        <p>${t.tagline}</p>
      </div>
      <div class="foot-links">
        <div><h4>${t.fEnergy}</h4><ul>
          <li><a href="${L("/products#solar")}">${t.solar}</a></li><li><a href="${L("/products#storage")}">${t.storage}</a></li>
          <li><a href="${L("/products#conversion")}">${t.inverters}</a></li><li><a href="${L("/products#portable")}">${t.portable}</a></li>
          <li><a href="${L("/products#ev")}">${t.ev}</a></li></ul></div>
        <div><h4>${t.fMeter}</h4><ul>
          <li><a href="${L("/meter#topup")}">${t.buy}</a></li><li><a href="${L("/meter#live")}">${t.check}</a></li>
          <li><a href="${L("/register")}">${t.register}</a></li><li><a href="${L("/meter#backend")}">${t.backend}</a></li>
          <li><a href="/founding50">${t.f50}</a></li></ul></div>
        <div><h4>${t.fCompany}</h4><ul>
          <li><a href="${L("/grid")}">${t.stationsLink}</a></li><li><a href="${L("/join")}">${t.fJoin}</a></li><li><a href="${L("/platform")}">${t.control}</a></li>
          <li><a href="${L("/about")}">${t.about}</a></li><li><a href="${L("/contact")}">${t.contact}</a></li>
          <li><a href="${L("/contact#help")}">${t.help}</a></li></ul></div>
      </div>
    </div>
    <div class="foot-offices">
      <div class="hq"><span class="role">${t.hq}</span><b>Ena Plus, Quincy</b>
        <address>1354 Hancock St, Suite 304, Quincy, MA 02169<br><a href="tel:+15157239517">+1 515 723 9517</a></address></div>
      <div><span class="role">${t.ng}</span><b>Enapoint Nigeria, Abuja</b>
        <address>No. 641 Samuel Jereton Mariere Rd, Apo–Gudu<br><a href="tel:+2348179189600">+234 817 918 9600</a></address></div>
      <div><span class="role">${t.qa}</span><b>ENA Plus Doha</b>
        <address>${t.doha}<br><a href="mailto:info@enapoint.com">info@enapoint.com</a></address></div>
    </div>
    <div class="foot-base">
      <span>&copy; 2026 Ena Plus. ${t.copy}</span>
      <nav class="foot-langs" aria-label="${esc(t.language)}">${langLinks}</nav>
      <nav aria-label="${esc(t.legal)}"><a href="${lang.prefix ? L("/contact#privacy") : "/privacy"}">${t.privacy}</a><a href="/partners/reference">${t.api}</a><a href="/dashboard">${t.staff}</a></nav>
    </div>
  </div>
</footer>`;
}

// Kept for any tooling that imports the English footer.
export const FOOTER = footer({ path: "/" }, LANGS[0], T.en);

function layout(meta, body, lang) {
  const t = T[lang.code];
  const url = `https://www.enapoint.com${pageUrl(meta.path, lang)}`;
  const scripts = ["i18n", "ena", "site", ...(meta.scripts || [])].map((s) => `<script src="/assets/js/${s}.js?v=${V}"></script>`).join("\n");
  const alternates = meta.noindex || meta.enOnly
    ? ""
    : LANGS.map((l) => `<link rel="alternate" hreflang="${l.code}" href="https://www.enapoint.com${pageUrl(meta.path, l)}">`).join("\n") +
      `\n<link rel="alternate" hreflang="x-default" href="https://www.enapoint.com${pageUrl(meta.path, LANGS[0])}">\n`;
  const fonts = lang.code === "ar"
    ? "family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Schibsted+Grotesk:wght@400;500;600;700;800"
    : "family=Schibsted+Grotesk:wght@400;500;600;700;800";
  return `<!DOCTYPE html>
<html lang="${lang.code}"${lang.dir ? ` dir="${lang.dir}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<meta name="theme-color" content="#16181b">
<meta property="og:site_name" content="ENA Plus">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="${lang.og}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://www.enapoint.com/assets/img/product/portable-hero.webp">
<link rel="canonical" href="${url}">
${alternates}<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/icon-512.png" sizes="512x512" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?${fonts}&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/site.css?v=${V}">
${meta.noindex ? '<meta name="robots" content="noindex">\n' : ""}</head>
<body${meta.over ? ' class="over"' : ""}>
<a class="skip" href="#main">${t.skip}</a>
${header(meta, lang, t)}
<main id="main">
${localizeHtml(body.trim(), lang)}
</main>
${footer(meta, lang, t)}
${scripts}
</body>
</html>
`;
}

const built = [];
for (const lang of LANGS) {
  const dir = lang.prefix ? path.join(pagesDir, lang.code) : pagesDir;
  for (const file of PAGE_FILES) {
    if (lang.prefix && readPage(path.join(pagesDir, file)).meta.enOnly) continue;
    const srcFile = path.join(dir, file);
    if (!fs.existsSync(srcFile)) throw new Error(`${path.relative(root, srcFile)}: missing ${lang.label} translation`);
    const { meta, body } = readPage(srcFile);
    const name = meta.file || (meta.path === "/" ? "index.html" : `${meta.path.slice(1)}.html`);
    const target = path.join(out, lang.prefix.slice(1), name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, layout(meta, body, lang));
    built.push(path.relative(root, target));
  }
}

// Sitemap with hreflang alternates for every language version.
const PRIORITY = { "/": "1.0", "/products": "0.9", "/meter": "0.9", "/grid": "0.8", "/platform": "0.8", "/platform/mqtt": "0.6", "/register": "0.8", "/join": "0.9" };
const EXTRA = [["/shop", "0.9"], ["/shop/terms", "0.4"], ["/founding50", "0.8"], ["/partners/setup", "0.6"], ["/partners/reference", "0.5"]];
const today = new Date().toISOString().slice(0, 10);
const entries = [];
for (const p of [...TRANSLATED]) {
  const alt = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="https://www.enapoint.com${pageUrl(p, l)}"/>`).join("\n");
  for (const l of LANGS) {
    entries.push(`  <url>\n    <loc>https://www.enapoint.com${pageUrl(p, l)}</loc>\n${alt}\n    <lastmod>${today}</lastmod>\n    <priority>${PRIORITY[p] || "0.7"}</priority>\n  </url>`);
  }
}
for (const [p, pr] of EXTRA) {
  if (fs.existsSync(path.join(out, `${p.slice(1)}.html`))) entries.push(`  <url>\n    <loc>https://www.enapoint.com${p}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${pr}</priority>\n  </url>`);
}
fs.writeFileSync(path.join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`);

console.log(`Built ${built.length} pages:\n  ${built.join("\n  ")}`);
