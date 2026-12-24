/* Postbuild for GitHub Pages:
   1. Copy index.html to 404.html so unknown paths still load the SPA.
   2. Pre-render a real <route>/index.html for the main deep-link routes
      (ROUTES below; the rest load through 404.html) so those URLs return
      HTTP 200 (GitHub Pages serves 404.html with a 404 status,
      which search engines refuse to index). Each copy gets a route-specific
      <title>, canonical and og:url so the indexed pages aren't duplicates. */

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SITE = 'https://andyxu.dev';

/* Route → title shown in search results. Keep in sync with windowConfig.ts
   (ROUTE_FOR_STATIC_WINDOW) and public/sitemap.xml. */
const ROUTES = {
  projects: 'Projects — Andy Xu',
  fun: 'Fun — Andy Xu',
  about: 'About Me — Andy Xu',
  resume: 'Résumé — Andy Xu',
  writings: 'Writings — Andy Xu',
  chess: 'Andy Chess Bot — Andy Xu',
  cmu: 'Carnegie Mellon, open world — Andy Xu',
  derby: 'Desktop Derby — Andy Xu',
  orbit: "Orbit — Andy Xu",
  desktop: "Andy Xu's Portfolio", // shareable, but intentionally not in the sitemap
};

const distPath = join(__dirname, 'dist');
const indexHtmlPath = join(distPath, 'index.html');

/* Routes that open straight into a big window: the page asks for that
   window's code (and the people's files) at once, alongside the site's own,
   instead of only once the site has loaded and started. Saves a phone a
   round of waiting on a direct visit; changes nothing else. */
const WARM = {
  cmu: 'src/windows/campus/CampusWindow.tsx',
  derby: 'src/windows/derby/DerbyWindow.tsx',
};
const PEOPLE = ['campus/people.bin.gz', 'campus/people.webp'];

const manifestPath = join(distPath, '.vite', 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;

/** The <link>s that start a lazily loaded module and everything it imports */
function warmLinks(entry) {
  if (!manifest || !manifest[entry]) return '';
  const loaded = new Set();
  // what the page loads anyway
  const page = manifest['index.html'];
  const skip = new Set([page?.file, ...(page?.imports ?? []).map((k) => manifest[k]?.file)]);
  const walk = (key) => {
    const chunk = manifest[key];
    if (!chunk || loaded.has(chunk.file)) return;
    loaded.add(chunk.file);
    for (const k of chunk.imports ?? []) walk(k);
  };
  walk(entry);
  const base = '/';
  const js = [...loaded].filter((f) => !skip.has(f)).map((f) => `<link rel="modulepreload" crossorigin href="${base}${f}">`);
  const people = PEOPLE.map((f) => `<link rel="preload" as="fetch" crossorigin href="${base}${f}">`);
  return [...js, ...people].join('\n    ');
}

try {
  const indexHtml = readFileSync(indexHtmlPath, 'utf8');

  writeFileSync(join(distPath, '404.html'), indexHtml, 'utf8');
  console.log('✓ Copied index.html to 404.html');

  for (const [route, title] of Object.entries(ROUTES)) {
    const url = `${SITE}/${route}/`;
    const html = indexHtml
      .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
      .replace(
        /<link rel="canonical" href="[^"]*"/,
        `<link rel="canonical" href="${url}"`,
      )
      .replace(
        /<meta property="og:url" content="[^"]*"/,
        `<meta property="og:url" content="${url}"`,
      )
      .replace(
        /<meta property="og:title" content="[^"]*"/,
        `<meta property="og:title" content="${title}"`,
      );
    const warm = WARM[route] ? warmLinks(WARM[route]) : '';
    if (WARM[route] && !warm) throw new Error(`no manifest entry for ${WARM[route]}`);
    const page = warm ? html.replace('</head>', `    ${warm}\n  </head>`) : html;
    const dir = join(distPath, route);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), page, 'utf8');
    console.log(`✓ Pre-rendered /${route}/index.html${warm ? ' (its window starts loading at once)' : ''}`);
  }
  rmSync(join(distPath, '.vite'), { recursive: true, force: true });
} catch (error) {
  console.error('Error in postbuild (copy-404.js):', error);
  process.exit(1);
}
