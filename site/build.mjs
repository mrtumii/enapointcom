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
const out = process.env.ENA_SITE_OUT || path.join(root, "public");
const V = "20261224b";
const SITE = "https://www.enapoint.com";

// What the pages may promise today: see site/settings.json. ENA_SITE_SETTINGS and
// ENA_SITE_OUT let the tests build other settings into another folder.
const settings = JSON.parse(process.env.ENA_SITE_SETTINGS || fs.readFileSync(path.join(root, "site", "settings.json"), "utf8"));
const FLAGS = {
  units: settings.sellsUnits === true,
  disco: settings.sellsDisco === true,
  topup: settings.sellsUnits === true || settings.sellsDisco === true,
  app: /^https:\/\/apps\.apple\.com\/.*id\d+/.test(settings.appStoreUrl || ""),
};
// <!--if units-->...<!--elif disco-->...<!--else-->...<!--endif--> in a page body. No nesting.
function choose(html) {
  const done = html.replace(/<!--if (\w+)-->([\s\S]*?)<!--endif-->/g, (_, first, rest) => {
    const parts = rest.split(/<!--(?:elif (\w+)|(else))-->/);
    if (!(first in FLAGS)) throw new Error(`Unknown setting in a page: ${first}`);
    if (FLAGS[first]) return parts[0];
    for (let i = 1; i < parts.length; i += 3) if (parts[i + 1] || FLAGS[parts[i]]) return parts[i + 2];
    return "";
  });
  if (/<!--(if|elif|else|endif)\b/.test(done)) throw new Error("Unclosed <!--if--> in a page");
  return done.replaceAll("{{appStoreUrl}}", settings.appStoreUrl || "");
}
const wording = (meta) => ({ ...meta, ...(FLAGS.disco && meta.whenDisco ? meta.whenDisco : FLAGS.units && meta.whenUnits ? meta.whenUnits : {}) });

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
    app: "ENA Point app", meterHelp: "Prepaid meter help", appTitle: "ENA Point, the iPhone app", appSoon: "Shop, keep your orders and check your ENA meter from your phone. Coming to the App Store.", appOut: "Shop, keep your orders and check your ENA meter from your phone.", appSee: "See the app", appGet: "Download on the App Store",
    sell: "Buy electricity and pay bills", kinds: { electricity: "Electricity", airtime: "Airtime", data: "Data", tv: "TV", internet: "Internet", exam: "Exam PINs" },
    buyMeter: "Buy a meter", svcTitle: "Meters and electricity", soon: "Coming soon", sBuyH: "Buy an ENA prepaid meter", sBuyP: "Single or three phase, for homes, landlords and estates. Check what’s left from any phone.", sBuyA: "See the meters", sTokH: "Electricity tokens and bills", sTokP: "Prepaid tokens and postpaid bills for {n} electricity companies, including Abuja, Ikeja and Eko. No account needed.", sTokA: "Buy electricity", sTokSoon: "Soon you’ll be able to pay for {n} electricity companies here, including Abuja, Ikeja and Eko.", sTokSoonA: "See the companies", sChkH: "Check your balance", sChkP: "Enter your ENA meter number to see the units left when it last reported.", sTopH: "Top up your ENA meter", sTopP: "Buy units with your meter number. See the price before you pay.", m1: "ENA single phase meter", m1P: "For a home, a shop or one tenant.", m3: "ENA three phase meter", m3P: "For larger homes, businesses and sites.", mPay: "Payment", mPayV: "Prepaid", mAcc: "Accuracy", mAccV: "Class 1", mNet: "Network", mNetV: "NB-IoT, with GPRS backup", mPrice: "Price on request", mAsk: "Get a price", mArt: "Drawing, not a photo of the meter", mNote: "Tell us how many meters you need and where. If an electricity company supplies you now, ask it before you change its meter.",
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
    app: "Application ENA Point", meterHelp: "Aide compteur (anglais)", appTitle: "ENA Point, l’application iPhone", appSoon: "Achetez, gardez vos commandes et consultez votre compteur ENA depuis votre téléphone. Bientôt sur l’App Store.", appOut: "Achetez, gardez vos commandes et consultez votre compteur ENA depuis votre téléphone.", appSee: "Voir l’application", appGet: "Télécharger dans l’App Store",
    sell: "Achetez de l’électricité et payez vos factures", kinds: { electricity: "Électricité", airtime: "Crédit d’appel", data: "Données mobiles", tv: "Télévision", internet: "Internet", exam: "Codes d’examen" },
    buyMeter: "Acheter un compteur", svcTitle: "Compteurs et électricité", soon: "Bientôt disponible", sBuyH: "Acheter un compteur prépayé ENA", sBuyP: "Monophasé ou triphasé, pour les logements, les bailleurs et les résidences. Consultez le crédit restant depuis votre téléphone.", sBuyA: "Voir les compteurs", sTokH: "Codes de recharge et factures d’électricité", sTokP: "Recharges prépayées et factures pour {n} distributeurs du Nigeria, dont Abuja, Ikeja et Eko. Sans créer de compte.", sTokA: "Acheter de l’électricité", sTokSoon: "Vous pourrez bientôt payer ici pour {n} distributeurs du Nigeria, dont Abuja, Ikeja et Eko.", sTokSoonA: "Voir les distributeurs", sChkH: "Consulter votre solde", sChkP: "Saisissez le numéro de votre compteur ENA pour voir le crédit restant lors de son dernier relevé.", sTopH: "Recharger votre compteur ENA", sTopP: "Achetez du crédit avec votre numéro de compteur. Le prix s’affiche avant le paiement.", m1: "Compteur ENA monophasé", m1P: "Pour un logement, une boutique ou un locataire.", m3: "Compteur ENA triphasé", m3P: "Pour les grands logements, les entreprises et les sites.", mPay: "Paiement", mPayV: "Prépayé", mAcc: "Précision", mAccV: "Classe 1", mNet: "Réseau", mNetV: "NB-IoT, avec secours GPRS", mPrice: "Prix sur demande", mAsk: "Demander un prix", mArt: "Dessin, et non une photo du compteur", mNote: "Dites-nous combien de compteurs il vous faut et où. Si un distributeur vous alimente déjà, consultez-le avant de remplacer son compteur.",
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
    app: "تطبيق ENA Point", meterHelp: "مساعدة العدادات (بالإنجليزية)", appTitle: "تطبيق ENA Point لهواتف iPhone", appSoon: "تسوّق واحتفظ بطلباتك واستعلم عن عداد ENA من هاتفك. قريبًا على App Store.", appOut: "تسوّق واحتفظ بطلباتك واستعلم عن عداد ENA من هاتفك.", appSee: "تعرّف على التطبيق", appGet: "التنزيل من App Store",
    sell: "اشترِ الكهرباء وادفع الفواتير", kinds: { electricity: "الكهرباء", airtime: "رصيد الهاتف", data: "بيانات الهاتف", tv: "التلفاز", internet: "الإنترنت", exam: "رموز الامتحانات" },
    buyMeter: "شراء عداد", svcTitle: "العدادات والكهرباء", soon: "قريبًا", sBuyH: "اشترِ عداد ENA مسبق الدفع", sBuyP: "أحادي أو ثلاثي الطور، للمنازل والملّاك والمجمعات السكنية. اطّلع على الرصيد المتبقي من أي هاتف.", sBuyA: "شاهد العدادات", sTokH: "رموز الكهرباء والفواتير", sTokP: "رموز الدفع المسبق والفواتير لعدد {n} من شركات الكهرباء في نيجيريا، منها أبوجا وإيكيجا وإيكو. دون حاجة إلى حساب.", sTokA: "اشترِ الكهرباء", sTokSoon: "قريبًا يمكنك الدفع هنا لعدد {n} من شركات الكهرباء في نيجيريا، منها أبوجا وإيكيجا وإيكو.", sTokSoonA: "شاهد الشركات", sChkH: "اعرف رصيدك", sChkP: "أدخل رقم عداد ENA لترى الوحدات المتبقية في آخر قراءة أرسلها.", sTopH: "اشحن عداد ENA", sTopP: "اشترِ الوحدات برقم عدادك، وشاهد السعر قبل الدفع.", m1: "عداد ENA أحادي الطور", m1P: "لمنزل أو متجر أو مستأجر واحد.", m3: "عداد ENA ثلاثي الطور", m3P: "للمنازل الكبيرة والشركات والمواقع.", mPay: "الدفع", mPayV: "مسبق الدفع", mAcc: "الدقة", mAccV: "الفئة 1", mNet: "الشبكة", mNetV: "NB-IoT مع GPRS احتياطيًا", mPrice: "السعر عند الطلب", mAsk: "اطلب السعر", mArt: "رسم توضيحي وليس صورة للعداد", mNote: "أخبرنا بعدد العدادات التي تحتاجها ومكانها. إذا كانت شركة كهرباء تزوّدك الآن، فاسألها قبل تغيير عدادها.",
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
  // Offer "Buy units" only while customers can really buy them. Until then the header offers the meter itself.
  const [meterLink, meterText] = FLAGS.topup ? ["/meter#topup", t.buy] : ["/meter#buy", t.buyMeter];
  const extra = FLAGS.topup ? ["/meter#buy", t.buyMeter] : ["/meter#live", t.check];
  const links = NAV.map(([k, href]) => `<a href="${L(href)}"${k === meta.nav ? ' aria-current="page"' : ""}>${t.nav[k]}</a>`).join("");
  return `<header class="site-header">
  <div class="wrap bar-in">
    <a class="brand" href="${L("/")}" aria-label="${esc(t.home)}"><img src="/assets/img/brand/ena-mark-sm.webp" alt="" width="26" height="27"><span>ENA <b>Plus</b></span></a>
    <nav class="site-nav" id="site-nav" aria-label="${esc(t.main)}">${links}<a class="nav-extra" data-buy-link href="${L(meterLink)}">${meterText}</a><a class="nav-extra" href="${L(extra[0])}">${extra[1]}</a><a class="nav-extra" href="${L("/contact?topic=sales")}">${t.quote}</a></nav>
    <div class="header-actions">
      ${switcher(meta, lang, t)}
      <a class="link buy" data-buy-link href="${L(meterLink)}">${meterText}</a>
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
          <li><a href="${L("/meter#buy")}">${t.buyMeter}</a></li>${FLAGS.topup ? `<li><a href="${L("/meter#topup")}">${t.buy}</a></li>` : ""}<li><a href="${L("/meter#live")}">${t.check}</a></li>
          <li><a href="${L("/register")}">${t.register}</a></li><li><a href="${L("/meter#backend")}">${t.backend}</a></li>
          <li><a href="/prepaid-meter-help">${t.meterHelp}</a></li>
          <li><a href="/founding50">${t.f50}</a></li></ul></div>
        <div><h4>${t.fCompany}</h4><ul>
          <li><a href="${L("/grid")}">${t.stationsLink}</a></li><li><a href="${L("/join")}">${t.fJoin}</a></li><li><a href="${L("/platform")}">${t.control}</a></li>
          <li><a href="/app">${t.app}</a></li><li><a href="${L("/about")}">${t.about}</a></li><li><a href="${L("/contact")}">${t.contact}</a></li>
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

// The iPhone app, on every page that people read (not the app's own page or order pages).
function appStrip(meta, t) {
  if (meta.noPromo || meta.noindex) return "";
  return `<aside class="app-strip" aria-label="${esc(t.app)}">
  <div class="wrap">
    <img src="/assets/img/app/1-shop.webp" alt="" width="660" height="1434" loading="lazy">
    <div><h2>${t.appTitle}</h2><p>${FLAGS.app ? t.appOut : t.appSoon}</p>
      <div class="actions">${FLAGS.app ? `<a class="btn light" href="${esc(settings.appStoreUrl)}">${t.appGet}</a>` : ""}<a class="btn ${FLAGS.app ? "glass" : "light"}" href="/app">${t.appSee}</a></div></div>
  </div>
</aside>
`;
}

// Facts for search engines (schema.org). Only what the page itself also says.
const ORG = {
  "@type": "Organization", "@id": `${SITE}/#organization`, name: "ENA Plus", alternateName: ["Ena Plus", "Enapoint", "ENA Point"],
  url: `${SITE}/`, logo: `${SITE}/icon-512.png`, email: "info@enapoint.com", telephone: "+1 515 723 9517",
  address: { "@type": "PostalAddress", streetAddress: "1354 Hancock St, Suite 304", addressLocality: "Quincy", addressRegion: "MA", postalCode: "02169", addressCountry: "US" },
};
const ABUJA = {
  "@type": "LocalBusiness", "@id": `${SITE}/#abuja`, name: "Enapoint Nigeria", parentOrganization: { "@id": `${SITE}/#organization` },
  url: `${SITE}/contact`, image: `${SITE}/assets/img/brand/share.jpg`, telephone: "+234 817 918 9600", email: "info@enapoint.com",
  address: { "@type": "PostalAddress", streetAddress: "No. 641 Samuel Jereton Mariere Rd, Apo–Gudu", addressLocality: "Abuja", addressRegion: "FCT", addressCountry: "NG" },
};
const shop = JSON.parse(fs.readFileSync(path.join(root, "netlify", "lib", "shop.json"), "utf8"));
const productData = (p) => ({
  "@type": "Product", name: p.name, description: p.description, sku: p.sku, category: p.category,
  image: `${SITE}/assets/img/shop/${p.image}.webp`, brand: { "@type": "Brand", name: "ENA" },
  offers: { "@type": "Offer", price: p.priceNgn, priceCurrency: "NGN", url: `${SITE}/shop`, seller: { "@id": `${SITE}/#organization` } },
});
function structured(meta) {
  const graph = {
    "/": () => [ORG, ABUJA, { "@type": "WebSite", "@id": `${SITE}/#website`, name: "ENA Plus", alternateName: "Enapoint", url: `${SITE}/`, publisher: { "@id": ORG["@id"] } }],
    "/contact": () => [ORG, ABUJA],
    "/shop": () => [ORG, { "@type": "ItemList", itemListElement: shop.products.filter((p) => p.mode === "buy").map((p, i) => ({ "@type": "ListItem", position: i + 1, item: productData(p) })) }],
    "/app": () => (FLAGS.app ? [ORG, { "@type": "MobileApplication", name: "ENA Point", operatingSystem: "iOS", applicationCategory: "ShoppingApplication", url: settings.appStoreUrl, offers: { "@type": "Offer", price: 0, priceCurrency: "USD" }, publisher: { "@id": ORG["@id"] } }] : []),
  }[meta.path]?.() || [];
  if (!graph.length) return "";
  return `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>\n`;
}

// The catalogue as plain HTML, so it can be read before (or without) shop.js, which replaces it.
const shopList = () => shop.products.map((p) =>
  `<article class="card product-card shop-card"><img src="/assets/img/shop/${p.image}.webp" alt="" width="800" height="600" loading="lazy"><h3 style="margin-top:10px">${esc(p.name)}</h3><p class="small product-summary">${esc(p.description)}</p><b class="product-price">${typeof p.priceNgn === "number" ? `₦${p.priceNgn.toLocaleString("en-US")}` : "On request"}</b></article>`).join("");

// The electricity companies we can sell for, from the same list the checkout uses.
const DISCOS = [...fs.readFileSync(path.join(root, "netlify", "lib", "disco.mts"), "utf8").matchAll(/\{ id: "[a-z-]+-electric", name: "([^"]+)" \}/g)].map((m) => m[1]);
if (!DISCOS.length) throw new Error("No electricity companies found in netlify/lib/disco.mts");
// Not on sale on the live site yet: see UNPROVEN in disco.mts.
const HELD = (fs.readFileSync(path.join(root, "netlify", "lib", "disco.mts"), "utf8").match(/const UNPROVEN = \[(.*?)\]/)?.[1].match(/[a-z]+-electric/g) ?? []);
const SOLD = [...fs.readFileSync(path.join(root, "netlify", "lib", "disco.mts"), "utf8").matchAll(/\{ id: "([a-z-]+-electric)", name: "([^"]+)" \}/g)].filter((m) => !HELD.includes(m[1])).map((m) => m[2]);
const companies = () => (FLAGS.disco ? SOLD : DISCOS);
const discoList = () => `<ul class="companies">${companies().map((d) => `<li dir="ltr">${esc(d)}</li>`).join("")}</ul>`;

// What people come for with a meter: buy one, buy electricity, check or top up.
function meterServices(lang, t) {
  const L = (h) => localize(h, lang);
  const n = companies().length;
  const item = (title, text, href, action, main, tag = "") =>
    `<article class="card service">${tag ? `<span class="tag warn">${tag}</span>` : ""}<h3>${title}</h3><p>${text.replace("{n}", n)}</p><a class="btn${main ? "" : " ghost"}" href="${L(href)}">${action}</a></article>`;
  return `<div class="grid g3">${[
    item(t.sBuyH, t.sBuyP, "/meter#buy", t.sBuyA, true),
    FLAGS.disco ? item(t.sTokH, t.sTokP, "/meter#topup", t.sTokA, true) : item(t.sTokH, t.sTokSoon, "/meter#tokens", t.sTokSoonA, false, t.soon),
    FLAGS.units ? item(t.sTopH, t.sTopP, "/meter#topup", t.buy, true) : item(t.sChkH, t.sChkP, "/meter#live", t.check, false),
  ].join("")}</div>`;
}

// The first thing on the home page once /api/shop says something is on sale: ena.js shows this list,
// with only the kinds on sale, in place of the figures and buttons under the headline.
const SELL_ICONS = {
  electricity: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>',
  airtime: '<path d="M7.5 2.5h9v19h-9zM10.8 18.5h2.4"/>',
  data: '<path d="M5 20v-4M9.7 20v-7M14.3 20V9M19 20V4"/>',
  tv: '<path d="M3.5 7.5h17V19h-17zM8 3l4 4.5L16 3"/>',
  internet: '<path d="M3 9.5a13 13 0 0 1 18 0M6.3 13a8.3 8.3 0 0 1 11.4 0M9.5 16.4a3.8 3.8 0 0 1 5 0M12 19.8v.1"/>',
  exam: '<path d="m2.5 9 9.5-4.5L21.5 9 12 13.5zM6.5 11v5c3 2.5 8 2.5 11 0v-5"/>',
};
const sellTiles = (lang, t) => `<nav class="sell" data-sell aria-label="${esc(t.sell)}" hidden><h2>${t.sell}</h2><ul>${Object.keys(SELL_ICONS).map((k) =>
  `<li data-sell-kind="${k}"><a href="${k === "electricity" && lang.prefix ? localize("/meter#topup", lang) : `/bills#${k}`}"><svg viewBox="0 0 24 24" aria-hidden="true">${SELL_ICONS[k]}</svg>${t.kinds[k]}</a></li>`).join("")}</ul></nav>`;

// The electricity form is written once, on the meter page, and shown again on /bills.
const topupForm = () => {
  const form = readPage(path.join(pagesDir, "meter.html")).body.match(/<form class="card raised" data-topup>[\s\S]*?<\/form>/)?.[0];
  if (!form) throw new Error("meter.html: the top-up form is missing");
  return form;
};

// ENA meters for sale. There is no price yet, so each one asks for a quote. When the owner
// sets prices, move them into netlify/lib/shop.json (the apps then need a picture of them too).
const meterArt = (phases) => {
  const w = 150 + (phases - 1) * 40, mid = 130;
  const x = mid - w / 2;
  const n = phases * 2 + 2;
  const ends = Array.from({ length: n }, (_, i) => `<circle cx="${x + ((i + 0.5) * w) / n}" cy="176" r="5"/>`).join("");
  return `<svg viewBox="0 0 260 220" aria-hidden="true"><rect x="${x}" y="22" width="${w}" height="176" rx="12" fill="#fff" stroke="#5c636b" stroke-width="2"/><rect x="${x + 18}" y="42" width="${w - 36}" height="50" rx="6" fill="#16181b"/><text x="${mid}" y="75" text-anchor="middle" direction="ltr" font-size="22" font-weight="700" fill="#fff">kWh</text><circle cx="${mid - 14}" cy="116" r="4" fill="#f26b1d"/><circle cx="${mid + 14}" cy="116" r="4" fill="#c9cdd2"/><path d="M${x} 154h${w}" stroke="#5c636b" stroke-width="2"/><g fill="none" stroke="#5c636b" stroke-width="2">${ends}</g></svg>`;
};
function metersForSale(lang, t) {
  const row = (k, v) => `<div class="spec-row"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  const one = (name, text, phases, ask) =>
    `<article class="card product-card meter-card"><div class="art">${meterArt(phases)}<span class="tiny">${t.mArt}</span></div><div><h3>${name}</h3><p class="small">${text}</p>${row(t.mPay, t.mPayV)}${row(t.mAcc, t.mAccV)}${row(t.mNet, t.mNetV)}<div class="product-actions"><b>${t.mPrice}</b><a class="btn" href="${localize(`/contact?product=${encodeURIComponent(ask)}`, lang)}" aria-label="${esc(`${t.mAsk}: ${name}`)}">${t.mAsk}</a></div></div></article>`;
  return `<div class="grid g2">${one(t.m1, t.m1P, 1, t.m1)}${one(t.m3, t.m3P, 3, t.m3)}</div><p class="small" style="margin-top:20px">${t.mNote}</p>`;
}

// Kept for any tooling that imports the English footer.
export const FOOTER = footer({ path: "/" }, LANGS[0], T.en);

function layout(rawMeta, body, lang) {
  const meta = wording(rawMeta);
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
<meta property="og:image" content="${SITE}/assets/img/brand/share.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${url}">
${alternates}<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/icon-512.png" sizes="512x512" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?${fonts}&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/site.css?v=${V}">
${meta.noindex ? '<meta name="robots" content="noindex">\n' : ""}${FLAGS.app ? `<meta name="apple-itunes-app" content="app-id=${settings.appStoreUrl.match(/id(\d+)/)[1]}">\n` : ""}${structured(meta)}</head>
<body${meta.over ? ' class="over"' : ""}>
<a class="skip" href="#main">${t.skip}</a>
${header(meta, lang, t)}
<main id="main">
${localizeHtml(choose(body).trim(), lang).replace("{{shopList}}", shopList).replace("{{meterServices}}", () => meterServices(lang, t)).replace("{{metersForSale}}", () => metersForSale(lang, t)).replace("{{discoList}}", discoList).replace("{{sellTiles}}", () => sellTiles(lang, t)).replace("{{topupForm}}", topupForm)}
</main>
${appStrip(meta, t)}${footer(meta, lang, t)}
${scripts}
</body>
</html>
`;
}

const built = [];
// A page's sitemap date moves only when the page itself changes, because search engines
// stop trusting dates that change on every build. File versions (?v=) don't count.
const sitemapFile = path.join(out, "sitemap.xml");
const oldDates = Object.fromEntries([...(fs.existsSync(sitemapFile) ? fs.readFileSync(sitemapFile, "utf8") : "").matchAll(/<loc>([^<]+)<\/loc>[\s\S]*?<lastmod>([^<]+)</g)].map((m) => [m[1], m[2]]));
const changed = new Set();
const same = (a, b) => a.replace(/\?v=\w+/g, "") === b.replace(/\?v=\w+/g, "");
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
    const html = layout(meta, body, lang);
    if (!fs.existsSync(target) || !same(fs.readFileSync(target, "utf8"), html)) changed.add(SITE + pageUrl(meta.path, lang));
    fs.writeFileSync(target, html);
    built.push(path.relative(root, target));
  }
}

// Sitemap with hreflang alternates for every language version.
const PRIORITY = { "/": "1.0", "/products": "0.9", "/meter": "0.9", "/grid": "0.8", "/platform": "0.8", "/platform/mqtt": "0.6", "/register": "0.8", "/join": "0.9" };
const EXTRA = [["/shop", "0.9"], ...(FLAGS.disco ? [["/bills", "1.0"]] : []), ["/app", "0.8"], ["/prepaid-meter-help", "0.8"], ["/shop/terms", "0.4"], ["/privacy", "0.3"], ["/founding50", "0.8"], ["/partners/setup", "0.6"], ["/partners/reference", "0.5"]];
const today = new Date().toISOString().slice(0, 10);
const dated = (url) => (changed.has(url) ? today : oldDates[url] || today);
const entries = [];
for (const p of [...TRANSLATED]) {
  const alt = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="https://www.enapoint.com${pageUrl(p, l)}"/>`).join("\n");
  for (const l of LANGS) {
    entries.push(`  <url>\n    <loc>https://www.enapoint.com${pageUrl(p, l)}</loc>\n${alt}\n    <lastmod>${dated(SITE + pageUrl(p, l))}</lastmod>\n    <priority>${PRIORITY[p] || "0.7"}</priority>\n  </url>`);
  }
}
for (const [p, pr] of EXTRA) {
  if (fs.existsSync(path.join(out, `${p.slice(1)}.html`))) entries.push(`  <url>\n    <loc>https://www.enapoint.com${p}</loc>\n    <lastmod>${dated(SITE + p)}</lastmod>\n    <priority>${pr}</priority>\n  </url>`);
}
fs.writeFileSync(sitemapFile, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`);

console.log(`Built ${built.length} pages:\n  ${built.join("\n  ")}`);
