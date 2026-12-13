import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

test('BD Tool / BDTOOL branding, MD APON credit, and BDTOOL workspace defaults are configured', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>BD Tool — Android App Builder<\/title>/);
  assert.match(html, /Developed by MD APON/);
  assert.match(html, /© BD Tool — Developed by MD APON/);
  assert.match(html, /https:\/\/github\.com\/siftifybd\/GHbuilder/);
  assert.doesNotMatch(html, /ghbuilder-studio/);
  assert.doesNotMatch(html, /gh-builder-android/);
  assert.doesNotMatch(html, /ghbuilder\.web\.app/);

  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.name, 'BD Tool');
  assert.equal(manifest.short_name, 'BDTOOL');

  const appJs = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(appJs, /const DEFAULT_BUILD_REPO = 'BDTOOL';/);
  assert.doesNotMatch(appJs, /DEFAULT_BUILD_REPO = 'ghbuilder-studio'/);
});

test('static Cloudflare Pages build script creates verified dist/ without server or test files', () => {
  const buildScriptUrl = new URL('../scripts/build.mjs', import.meta.url);
  execFileSync(process.execPath, [buildScriptUrl.pathname], { stdio: 'pipe' });

  const distUrl = new URL('../dist/', import.meta.url);
  assert.ok(fs.existsSync(new URL('index.html', distUrl)));
  assert.ok(fs.existsSync(new URL('admin/index.html', distUrl)));
  assert.ok(fs.existsSync(new URL('manifest.webmanifest', distUrl)));
  assert.ok(fs.existsSync(new URL('sw.js', distUrl)));
  assert.ok(fs.existsSync(new URL('sitemap.xml', distUrl)));
  assert.ok(fs.existsSync(new URL('robots.txt', distUrl)));
  assert.ok(fs.existsSync(new URL('favicon.svg', distUrl)));
  assert.ok(fs.existsSync(new URL('og-image.png', distUrl)));
  assert.ok(fs.existsSync(new URL('pwa-192x192.png', distUrl)));
  assert.ok(fs.existsSync(new URL('pwa-512x512.png', distUrl)));
  assert.ok(fs.existsSync(new URL('pwa-maskable-512x512.png', distUrl)));
  assert.ok(fs.existsSync(new URL('css/styles.css', distUrl)));
  assert.ok(fs.existsSync(new URL('css/admin.css', distUrl)));
  assert.ok(fs.existsSync(new URL('js/app.js', distUrl)));
  assert.ok(fs.existsSync(new URL('js/admin.js', distUrl)));
  assert.ok(fs.existsSync(new URL('js/firebase-config.js', distUrl)));
  assert.ok(fs.existsSync(new URL('js/firebase-auth.js', distUrl)));
  assert.ok(fs.existsSync(new URL('js/firebase-stats.js', distUrl)));
  assert.ok(fs.existsSync(new URL('template/build-apk.yml', distUrl)));
  assert.ok(fs.existsSync(new URL('_headers', distUrl)));

  assert.equal(fs.existsSync(new URL('server.js', distUrl)), false);
  assert.equal(fs.existsSync(new URL('package.json', distUrl)), false);
  assert.equal(fs.existsSync(new URL('tests', distUrl)), false);
  assert.equal(fs.existsSync(new URL('functions', distUrl)), false);
  assert.equal(fs.existsSync(new URL('scripts', distUrl)), false);
  assert.equal(fs.existsSync(new URL('database.rules.json', distUrl)), false);
});

