import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditProjectReadiness,
  buildQrMatrix,
  buildZipArchive,
  generateAppAdsTxt,
  generateAssetLinksJson,
  generateGhbuilderBadgeMarkdown,
  generatePrivacyPolicy,
  generatePublicRepoBundle,
  GHBRIDGE_SNIPPETS,
  HTML_STARTER_TEMPLATES,
  translateBuildAnnotation,
} from '../js/studio-kit.js';
import { isZip } from '../js/validate.js';

test('buildQrMatrix generates valid square finder patterns for GitHub release URLs', () => {
  const url = 'https://github.com/octocat/BDTOOL/releases/download/build-123456/app-release.apk';
  const grid = buildQrMatrix(url);
  assert.ok(Array.isArray(grid) && grid.length >= 29);
  assert.equal(grid.length, grid[0].length);
  // Top-left 7x7 finder border checks
  assert.equal(grid[0][0], 1);
  assert.equal(grid[0][6], 1);
  assert.equal(grid[6][0], 1);
  assert.equal(grid[3][3], 1);
  assert.equal(grid[1][1], 0);
});

test('generatePrivacyPolicy accurately reflects enabled permissions and SDKs', () => {
  const res = generatePrivacyPolicy({
    appName: 'Shop Demo',
    packageName: 'com.demo.shop',
    contactEmail: 'privacy@demo.com',
    permissions: { camera: true, location: true },
    admobAppId: 'ca-app-pub-1234567890123456~1234567890',
    hasFirebase: true,
  });
  assert.match(res.md, /Shop Demo/);
  assert.match(res.md, /com\.demo\.shop/);
  assert.match(res.md, /Camera/);
  assert.match(res.md, /Location/);
  assert.match(res.md, /AdMob/);
  assert.match(res.md, /Firebase/);
  assert.match(res.html, /mailto:privacy@demo\.com/);
});

test('starter HTML templates include all 7 templates with viewport meta', () => {
  for (const key of ['bio', 'business', 'utility', 'news', 'radio', 'quiz', 'portfolio']) {
    assert.ok(HTML_STARTER_TEMPLATES[key], `Missing template ${key}`);
    assert.ok(HTML_STARTER_TEMPLATES[key].includes('viewport'), `Missing viewport in ${key}`);
  }
});

test('developer verification generators emit valid assetlinks.json and app-ads.txt', () => {
  const jsonText = generateAssetLinksJson({
    packageName: 'com.demo.shop',
    sha256: 'aa:bb:cc:dd',
  });
  const parsed = JSON.parse(jsonText);
  assert.equal(parsed[0].target.package_name, 'com.demo.shop');
  assert.equal(parsed[0].target.sha256_cert_fingerprints[0], 'AA:BB:CC:DD');
  assert.deepEqual(parsed[0].relation, ['delegate_permission/common.handle_all_urls']);

  const adsWithId = generateAppAdsTxt({ admobAppId: 'ca-app-pub-1234567890123456~1234567890' });
  assert.equal(adsWithId.trim(), 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0');

  const adsFallback = generateAppAdsTxt({});
  assert.equal(adsFallback.trim(), 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0');
});

test('buildZipArchive emits valid PKZIP bytes with central directory and EOCD', () => {
  const bytes = buildZipArchive(new Map([
    ['app/build.gradle', 'plugins {}'],
    ['README.md', new TextEncoder().encode('# App')],
  ]));
  assert.equal(isZip(bytes), true);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('app/build.gradle'));
  assert.ok(text.includes('README.md'));
  const eocdOffset = bytes.length - 22;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(dv.getUint16(eocdOffset + 8, true), 2);
});

test('auditProjectReadiness scores Play Store readiness accurately', () => {
  const ready = auditProjectReadiness({
    appName: 'Brand Shop',
    packageName: 'com.brand.shop',
    source: 'website',
    url: 'https://brand.shop',
    outputFormat: 'aab',
    signingMode: 'auto',
    minSdk: 24,
    r8Shrink: true,
    privacyEmail: 'dev@brand.shop',
    deepLinkHost: 'brand.shop',
  }, { hasLoadedIcon: true, hasSha256: true });
  assert.equal(ready.score, 100);
  assert.equal(ready.passed, ready.total);

  const weak = auditProjectReadiness({
    appName: '',
    packageName: 'com.example.demo',
    source: 'website',
    url: '',
    outputFormat: 'apk',
    buildVariant: 'debug',
  });
  assert.ok(weak.score < 50);
});

test('GHBridge snippets, README badge markdown, and build annotation translator work', () => {
  assert.ok(GHBRIDGE_SNIPPETS.length >= 6);
  const badge = generateGhbuilderBadgeMarkdown({ repo: 'octocat/Hello-World' });
  assert.match(badge.markdown, /\?repo=octocat%2FHello-World/);
  assert.match(badge.markdown, /BD Tool/);
  assert.match(badge.markdown, /Build%20APK-BDTOOL/);
  assert.match(badge.html, /<a href=/);

  assert.match(translateBuildAnnotation('Keystore was tampered with, or password was incorrect'), /Keystore/);
  assert.match(translateBuildAnnotation('java.lang.OutOfMemoryError: Java heap space'), /R8/);
});

test('generatePublicRepoBundle outputs README badge, self-contained GitHub Action workflow, Android project, config, and HTML fallback', () => {
  const webBundle = generatePublicRepoBundle({
    repoFullName: 'alice/shop-app',
    appName: 'Alice Shop',
    packageName: 'com.alice.shop',
    startUrl: 'https://shop.alice.dev',
    outputFormat: 'both',
    description: 'Official mobile store',
  });
  assert.equal(webBundle.workflowPath, '.github/workflows/android-apk.yml');
  assert.ok(webBundle.files.has('README.md'));
  assert.ok(webBundle.files.has('.github/workflows/android-apk.yml'));
  assert.ok(webBundle.files.has('ghbuilder.config.json'));
  assert.ok(webBundle.files.has('app/build.gradle'));
  assert.ok(webBundle.files.has('settings.gradle'));
  assert.ok(webBundle.files.has('app/src/main/AndroidManifest.xml'));
  assert.equal(webBundle.files.has('web/index.html'), false);
  assert.match(webBundle.files.get('README.md'), /\?repo=alice%2Fshop-app/);
  const wfText = webBundle.files.get('.github/workflows/android-apk.yml');
  assert.doesNotMatch(wfText, /gh-builder-android\/GHbuilder@v1/);
  assert.match(wfText, /Build Android App \(BDTOOL\)/);
  assert.match(wfText, /-BDTOOL-/);
  assert.match(wfText, /gradle\/actions\/setup-gradle@v4/);
  assert.match(wfText, /platforms;android-36/);
  assert.match(wfText, /gradle bundleRelease -PghbNoAbiSplit=true/);
  assert.match(wfText, /upload-artifact@v4/);

  const htmlBundle = generatePublicRepoBundle({
    repoFullName: 'alice/notes-app',
    appName: 'Offline Notes',
    packageName: 'com.alice.notes',
    html: '<h1>Hello</h1>',
    encryptAssets: true,
  });
  assert.equal(htmlBundle.files.get('web/index.html'), '<h1>Hello</h1>');
  assert.equal(new TextDecoder().decode(htmlBundle.files.get('app/src/main/assets/www/index.html')), '<h1>Hello</h1>');
  assert.ok(htmlBundle.files.has('app/src/main/java/com/alice/notes/GHVault.java'));
  assert.ok(htmlBundle.files.has('GHBuilderSeal.java'));
  assert.match(htmlBundle.files.get('.github/workflows/android-apk.yml'), /java GHBuilderSeal\.java/);
  assert.equal(JSON.parse(htmlBundle.files.get('ghbuilder.config.json')).encryptAssets, true);
});

