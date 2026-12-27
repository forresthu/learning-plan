// Runs after the build. Puts the landing page's HTML and the details search engines and link previews need into
// index.html, and writes robots.txt and sitemap.xml.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { renderLanding } from "../dist/ssr/prerender.js";

const SITE_URL = "https://learning-plan.learning-plan.workers.dev";
// Proves to Google Search Console who owns SITE_URL. Keep it: Google checks again from time to time.
const GOOGLE_VERIFICATION = "_dCNwccXmcKaMrH76qHB6P3YNwPPjNmb3Ainh60pTYc";
const VIDEO_DATE = "2026-12-26";

const out = new URL("../dist/client/", import.meta.url);
const page = new URL("index.html", out);
let html = readFileSync(page, "utf8");

const landing = renderLanding();
if (!landing.includes("<h1")) throw new Error("prerender: the landing page didn't render");
for (const [, file] of landing.matchAll(/(?:src|poster)="(\/[^"]+)"/g)) {
  if (!existsSync(new URL(`.${file}`, out))) throw new Error(`prerender: the landing page uses ${file}, which isn't in the build`);
}

const title = html.match(/<title>(.*?)<\/title>/)[1];
const description = html.match(/<meta name="description" content="(.*?)"/)[1];
const image = `${SITE_URL}/og.jpg`;
const video = readdirSync(new URL("assets/", out)).find((f) => f.endsWith(".mp4"));

const data = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: "Learning Plan", url: `${SITE_URL}/` },
    { "@type": "WebApplication", name: "Learning Plan", url: `${SITE_URL}/`, description, image, applicationCategory: "EducationalApplication", operatingSystem: "Any" },
    {
      "@type": "VideoObject",
      name: "Learning Plan in 46 seconds",
      description: "Planning with AI, taking notes, and keeping plans, materials and notes in one place.",
      thumbnailUrl: image,
      contentUrl: `${SITE_URL}/assets/${video}`,
      uploadDate: VIDEO_DATE,
      duration: "PT46S",
    },
  ],
};

const seo = `<meta name="google-site-verification" content="${GOOGLE_VERIFICATION}" />
    <link rel="canonical" href="${SITE_URL}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Learning Plan" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${SITE_URL}/" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;

for (const [mark, value] of [["<!--seo-->", seo], ["<!--landing-->", landing]]) {
  if (!html.includes(mark)) throw new Error(`prerender: ${mark} is missing from index.html`);
  html = html.replace(mark, () => value);
}
writeFileSync(page, html);

// /api must stay open: Google runs the page's scripts, which ask it whether anyone is signed in.
writeFileSync(new URL("robots.txt", out), `User-agent: *\nDisallow: /auth/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
writeFileSync(
  new URL("sitemap.xml", out),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${["/", "/privacy", "/terms"].map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`).join("\n")}
</urlset>
`,
);
console.log("✓ landing page, robots.txt and sitemap.xml written");
