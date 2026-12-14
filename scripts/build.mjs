import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const VERIFY_ONLY = process.argv.includes('--verify-only');

const ROOT_ASSETS = [
  'index.html',
  'favicon.svg',
  'manifest.webmanifest',
  'sw.js',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
  '_headers',
  'og-image.png',
  'apple-touch-icon.png',
  'pwa-192x192.png',
  'pwa-512x512.png',
  'pwa-maskable-512x512.png',
];

const ASSET_DIRS = ['admin', 'verify-email', 'css', 'js', 'public'];
const TEMPLATE_FILES = ['template/build-apk.yml'];

function copyFileSafe(relPath) {
  const src = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required source file: ${relPath}`);
  }
  const dest = path.join(DIST_DIR, relPath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDirSafe(relDir) {
  const srcDir = path.join(ROOT_DIR, relDir);
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Missing required source directory: ${relDir}`);
  }
  const destDir = path.join(DIST_DIR, relDir);
  fs.cpSync(srcDir, destDir, { recursive: true });
}

function resolveDistTarget(rawRef, baseRelDir = '') {
  const cleaned = String(rawRef || '').split('#')[0].split('?')[0].trim();
  if (!cleaned || cleaned === '.' || cleaned === './' || cleaned === '/') {
    return path.join(DIST_DIR, 'index.html');
  }
  const normalized = cleaned.replace(/^\/+/, '');
  return path.resolve(DIST_DIR, baseRelDir, normalized);
}

function isLocalUrl(ref) {
  const val = String(ref || '').trim();
  if (!val) return false;
  return !/^(https?:|data:|blob:|mailto:|tel:|#)/i.test(val);
}

function verifyDist() {
  const failures = [];
  const checkFile = (relPath, context) => {
    const abs = path.join(DIST_DIR, relPath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      failures.push(`Missing file in dist (${context}): ${relPath}`);
    }
  };

  for (const file of [...ROOT_ASSETS, ...TEMPLATE_FILES]) {
    checkFile(file, 'required asset');
  }

  for (const forbidden of [
    'server.js',
    'package.json',
    'tests',
    '.github',
    'docs',
    'Screenshot',
    'functions',
    'scripts',
    'database.rules.json',
    'firestore.rules',
    '.firebaserc',
    'firebase.json',
  ]) {
    if (fs.existsSync(path.join(DIST_DIR, forbidden))) {
      failures.push(`Forbidden non-runtime entry present in dist: ${forbidden}`);
    }
  }

  for (const [htmlRel, baseDir] of [
    ['index.html', ''],
    ['admin/index.html', 'admin'],
    ['verify-email/index.html', 'verify-email'],
  ]) {
    const htmlPath = path.join(DIST_DIR, htmlRel);
    if (!fs.existsSync(htmlPath)) {
      failures.push(`Missing required HTML file in dist: ${htmlRel}`);
      continue;
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    const attrRe = /<(?:link|script|img|source)\b[^>]*?\b(?:href|src)="([^"]+)"/gi;
    for (const match of html.matchAll(attrRe)) {
      const ref = match[1];
      if (!isLocalUrl(ref)) continue;
      const target = resolveDistTarget(ref, baseDir);
      if (!fs.existsSync(target)) {
        failures.push(`Broken ${htmlRel} asset reference: "${ref}"`);
      }
    }
    const metaImgRe = /<meta\b[^>]*?\b(?:property|name)="(?:og:image(?::secure_url)?|twitter:image)"[^>]*?\bcontent="([^"]+)"/gi;
    for (const match of html.matchAll(metaImgRe)) {
      const ref = match[1];
      if (!isLocalUrl(ref)) continue;
      const target = resolveDistTarget(ref, baseDir);
      if (!fs.existsSync(target)) {
        failures.push(`Broken ${htmlRel} meta image reference: "${ref}"`);
      }
    }
  }

  const manifestPath = path.join(DIST_DIR, 'manifest.webmanifest');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      for (const icon of manifest.icons || []) {
        if (isLocalUrl(icon.src) && !fs.existsSync(resolveDistTarget(icon.src))) {
          failures.push(`Missing manifest icon in dist: "${icon.src}"`);
        }
      }
    } catch (err) {
      failures.push(`Invalid manifest.webmanifest JSON: ${err.message}`);
    }
  }

  const swPath = path.join(DIST_DIR, 'sw.js');
  if (fs.existsSync(swPath)) {
    const swText = fs.readFileSync(swPath, 'utf8');
    const arrayMatch = swText.match(/SHELL_ASSETS\s*=\s*\[([\s\S]*?)\]/);
    if (arrayMatch) {
      for (const m of arrayMatch[1].matchAll(/['"]([^'"]+)['"]/g)) {
        const asset = m[1];
        if (!isLocalUrl(asset)) continue;
        if (!fs.existsSync(resolveDistTarget(asset))) {
          failures.push(`Missing sw.js precache asset in dist: "${asset}"`);
        }
      }
    }
  }

  const jsDir = path.join(DIST_DIR, 'js');
  if (fs.existsSync(jsDir)) {
    for (const entry of fs.readdirSync(jsDir)) {
      if (!entry.endsWith('.js')) continue;
      const src = fs.readFileSync(path.join(jsDir, entry), 'utf8');
      for (const m of src.matchAll(/\bimport\s+[\s\S]*?\bfrom\s+['"](\.[^'"]+)['"]/g)) {
        const target = resolveDistTarget(m[1], 'js');
        if (!fs.existsSync(target)) {
          failures.push(`Missing JS module import "${m[1]}" referenced by js/${entry}`);
        }
      }
    }
  }

  const sitemapPath = path.join(DIST_DIR, 'sitemap.xml');
  if (fs.existsSync(sitemapPath)) {
    const sitemapText = fs.readFileSync(sitemapPath, 'utf8').trim();
    if (!sitemapText.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
      failures.push('sitemap.xml must start with UTF-8 XML declaration');
    }
    if (!/<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemapText) || !sitemapText.endsWith('</urlset>')) {
      failures.push('sitemap.xml is missing valid <urlset> root element');
    }
    const locs = [...sitemapText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
    if (locs.length === 0) {
      failures.push('sitemap.xml contains no <loc> entries');
    }
    for (const loc of locs) {
      if (!/^https:\/\/bdtoolbox\.pages\.dev(\/|$)/.test(loc)) {
        failures.push(`sitemap.xml contains non-production <loc>: "${loc}"`);
      }
      if (/localhost|127\.0\.0\.1|\.run\.app/i.test(loc)) {
        failures.push(`sitemap.xml contains forbidden dev/preview <loc>: "${loc}"`);
      }
    }
  }

  const robotsPath = path.join(DIST_DIR, 'robots.txt');
  if (fs.existsSync(robotsPath)) {
    const robotsText = fs.readFileSync(robotsPath, 'utf8');
    if (!/^User-agent:\s*\*/m.test(robotsText) || !/^Allow:\s*\//m.test(robotsText)) {
      failures.push('robots.txt must allow crawlers with User-agent: * and Allow: /');
    }
    if (!/^Sitemap:\s*https:\/\/bdtoolbox\.pages\.dev\/sitemap\.xml\s*$/m.test(robotsText)) {
      failures.push('robots.txt must contain exact Sitemap: https://bdtoolbox.pages.dev/sitemap.xml directive');
    }
  }

  if (failures.length > 0) {
    throw new Error(`dist verification failed:\n- ${failures.join('\n- ')}`);
  }
}

if (!VERIFY_ONLY) {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });
  for (const rel of ROOT_ASSETS) copyFileSafe(rel);
  for (const dir of ASSET_DIRS) copyDirSafe(dir);
  for (const tpl of TEMPLATE_FILES) copyFileSafe(tpl);
}

verifyDist();
console.log(VERIFY_ONLY ? 'Verified existing dist/ build output.' : 'Built and verified static dist/ output for Cloudflare Pages.');
