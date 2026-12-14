import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('no stale apk-builder-gh, Cloud Functions, Storage, or Custom Claims references remain in codebase', () => {
  const filesToScan = [
    '.firebaserc',
    'firebase.json',
    'database.rules.json',
    'index.html',
    'admin/index.html',
    'js/firebase-config.js',
    'js/firebase-stats.js',
    'js/firebase-auth.js',
    'js/admin.js',
    'js/app.js',
    'package.json',
  ];
  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(content, /apk-builder-gh/i, `Found stale apk-builder-gh in ${rel}`);
    assert.doesNotMatch(content, /G-TV9T1YQMLZ/i, `Found stale measurementId in ${rel}`);
    assert.doesNotMatch(content, /firebase-functions/i, `Found prohibited firebase-functions in ${rel}`);
    assert.doesNotMatch(content, /firebase-admin/i, `Found prohibited firebase-admin in ${rel}`);
    assert.doesNotMatch(content, /cloudfunctions\.net/i, `Found prohibited cloudfunctions.net in ${rel}`);
    assert.doesNotMatch(content, /httpsCallable/i, `Found prohibited httpsCallable in ${rel}`);
    assert.doesNotMatch(content, /firebase-storage/i, `Found prohibited firebase-storage in ${rel}`);
    assert.doesNotMatch(content, /setCustomUserClaims/i, `Found prohibited setCustomUserClaims in ${rel}`);
  }

  assert.equal(fs.existsSync(path.join(ROOT, 'functions', 'package.json')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'functions', 'index.js')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'functions', 'core.mjs')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts', 'bootstrap-admin.mjs')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'firestore.rules')), false);
});

test('RTDB database.rules.json enforces default-deny, Super Admin governance, append-only logs, and token bans', () => {
  const rulesDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
  const r = rulesDoc.rules;
  assert.equal(r['.read'], false);
  assert.equal(r['.write'], false);
  assert.match(r.admins['.read'], /super_admin/);
  assert.equal(r.admins['.write'], false);
  assert.match(r.admins['$uid']['.write'], /super_admin/);
  assert.match(r.admins['$uid']['.write'], /\$uid !== auth\.uid/);
  assert.match(r.adminLogs['.read'], /email_verified === true/);
  assert.equal(r.adminLogs['.write'], false);
  assert.match(r.adminLogs['$logId']['.write'], /!data\.exists\(\)/);
  assert.equal(r.system.settings['.read'], true);
  assert.match(r.system.settings['.write'], /super_admin/);
  assert.equal(r.system.announcements['.read'], true);
  assert.match(r.system.announcements['$annId']['.write'], /email_verified === true/);
  assert.match(r.users['$uid'].status['.write'], /manualApprovalEnabled/);
  assert.match(r.users['$uid'].status['.write'], /newData\.child\('role'\)\.val\(\) === 'user'/);
  assert.match(r.users['$uid'].projects['$projectId']['.validate'], /!newData\.hasChild\('token'\)/);
});

test('GitHub tokens are never persisted in localStorage', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(appJs, /scrubLegacySessionTokens/);
  assert.doesNotMatch(appJs, /saveSession\(\{\s*token/);
});

test('template/build-apk.yml does NOT silently fallback from failed Release build to Debug APK', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'template/build-apk.yml'), 'utf8');
  assert.doesNotMatch(yml, /flutter build apk --release\s*\|\|\s*flutter build apk --debug/);
  assert.doesNotMatch(yml, /assembleRelease[^\n]*\|\|[^\n]*assembleDebug/);
  assert.match(yml, /if build_var != 'debug' and \('debug' in low/);
  assert.match(yml, /if \[ "\$\{#ASSETS\[@\]\}" -eq 0 \]; then/);
});

test('SEO verification meta tag, canonical link, sitemap.xml XML structure, robots.txt, and _headers are valid', () => {
  const indexHtml = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(
    indexHtml,
    /<meta name="google-site-verification" content="x4_sAY-6XVHu6yitlwlRYhywitxzLvqx5VQp5LUTu6I" \/>/,
  );
  assert.match(indexHtml, /<link rel="canonical" href="https:\/\/bdtoolbox\.pages\.dev\/" \/>/);

  const sitemap = fs.readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8');
  assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /<loc>https:\/\/bdtoolbox\.pages\.dev\/<\/loc>/);
  assert.match(sitemap, /<\/urlset>\s*$/);
  assert.doesNotMatch(sitemap, /llms\.txt|localhost|127\.0\.0\.1|admin|verify-email/);

  const robots = fs.readFileSync(new URL('../robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /^User-agent:\s*\*$/m);
  assert.match(robots, /^Allow:\s*\/$/m);
  assert.doesNotMatch(robots, /^Disallow:\s*\/$/m);
  assert.match(robots, /^Sitemap:\s*https:\/\/bdtoolbox\.pages\.dev\/sitemap\.xml$/m);

  const headers = fs.readFileSync(new URL('../_headers', import.meta.url), 'utf8');
  assert.match(headers, /\/sitemap\.xml\s+Content-Type:\s*application\/xml;\s*charset=utf-8/);
  assert.match(headers, /\/robots\.txt\s+Content-Type:\s*text\/plain;\s*charset=utf-8/);
});
