// Sends first-time visitors from French- and Arabic-speaking countries to the
// matching translation of the page they asked for. English stays at the root.
//
// - An explicit choice (the ena_lang cookie, set by the language menu) always wins.
// - Countries with more than one common language (Canada, Belgium, Morocco...) use
//   the browser's language preference to pick between them.
// - Search engines are never redirected; they find each version through hreflang.

type Context = { geo?: { country?: { code?: string } }; cookies: { get(name: string): string | undefined } };

const SUPPORTED = ["en", "fr", "ar"];

// Country -> candidate languages, default first.
const COUNTRY_LANGS: Record<string, string[]> = {};
const add = (langs: string[], codes: string) => codes.split(" ").forEach((c) => (COUNTRY_LANGS[c] = langs));

// French-speaking
add(["fr"], "FR MC SN CI ML BF NE GN BJ TG GA CG CD CF BI HT NC PF RE GP MQ GF YT PM WF BL MF");
// Bilingual French and English
add(["fr", "en"], "BE CH LU");
add(["en", "fr"], "CA CM MU SC RW VU");
// Arabic-speaking
add(["ar"], "SA AE QA KW BH OM YE IQ JO SY PS EG LY SD");
// Arabic with French widely used
add(["ar", "fr"], "MA DZ TN MR LB TD DJ KM");

const BOTS = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|lighthouse|headless/i;

function preferred(acceptLanguage: string | null): string[] {
  if (!acceptLanguage) return [];
  return acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { lang: tag.slice(0, 2).toLowerCase(), q: q ? Number(q) : 1 };
    })
    .filter((x) => x.lang && !Number.isNaN(x.q))
    .sort((a, b) => b.q - a.q)
    .map((x) => x.lang);
}

function pickLanguage(country: string | undefined, acceptLanguage: string | null): string {
  const browser = preferred(acceptLanguage);
  const candidates = country ? COUNTRY_LANGS[country] : undefined;
  if (candidates) {
    if (candidates.length === 1) return candidates[0];
    const match = browser.find((l) => candidates.includes(l));
    return match || candidates[0];
  }
  // Unknown or English-speaking country: honour a French or Arabic browser.
  const first = browser.find((l) => SUPPORTED.includes(l));
  return first || "en";
}

export default async (req: Request, context: Context) => {
  if (req.method !== "GET" && req.method !== "HEAD") return;
  if (BOTS.test(req.headers.get("user-agent") || "")) return;

  const chosen = context.cookies.get("ena_lang");
  const lang = chosen && SUPPORTED.includes(chosen)
    ? chosen
    : pickLanguage(context.geo?.country?.code, req.headers.get("accept-language"));
  if (lang === "en") return;

  const url = new URL(req.url);
  const target = new URL((url.pathname === "/" ? `/${lang}/` : `/${lang}${url.pathname}`) + url.search, url);
  return new Response(null, {
    status: 302,
    headers: { location: target.toString(), "cache-control": "no-store", vary: "cookie, accept-language" },
  });
};

export const config = {
  path: ["/", "/products", "/meter", "/grid", "/platform", "/platform/mqtt", "/about", "/contact", "/register", "/join"],
};
