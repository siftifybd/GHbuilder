import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIREBASE_CONFIG, formatTotalBuildCount, formatTotalBuildDisplay } from '../js/firebase-stats.js';

test('firebase config uses golden-ripsaw-449503-c9 project and measurementId without stale references', () => {
  assert.equal(FIREBASE_CONFIG.projectId, 'golden-ripsaw-449503-c9');
  assert.equal(FIREBASE_CONFIG.authDomain, 'golden-ripsaw-449503-c9.firebaseapp.com');
  assert.equal(FIREBASE_CONFIG.databaseURL, 'https://golden-ripsaw-449503-c9-default-rtdb.firebaseio.com');
  assert.equal(FIREBASE_CONFIG.storageBucket, 'golden-ripsaw-449503-c9.firebasestorage.app');
  assert.equal(FIREBASE_CONFIG.messagingSenderId, '732970624069');
  assert.equal(FIREBASE_CONFIG.appId, '1:732970624069:web:50e3dd35eb4b6fbd582f2c');
  assert.equal(FIREBASE_CONFIG.measurementId, 'G-M5L0EKSVR8');
});

test('formatTotalBuildCount shows up to 99999 exact digits then switches to YouTube-style K/M/B', () => {
  assert.equal(formatTotalBuildCount(0), '0');
  assert.equal(formatTotalBuildCount(-5), '0');
  assert.equal(formatTotalBuildCount(9898), '9898');
  assert.equal(formatTotalBuildCount(99999), '99999');
  assert.equal(formatTotalBuildCount(100000), '100K');
  assert.equal(formatTotalBuildCount(245900), '245K');
  assert.equal(formatTotalBuildCount(999999), '999K');
  assert.equal(formatTotalBuildCount(1000000), '1M');
  assert.equal(formatTotalBuildCount(1250000), '1.2M');
  assert.equal(formatTotalBuildCount(12500000), '12M');
  assert.equal(formatTotalBuildCount(1500000000), '1.5B');

  assert.equal(formatTotalBuildDisplay(9898), '9898+ APK');
  assert.equal(formatTotalBuildDisplay(99999), '99999+ APK');
  assert.equal(formatTotalBuildDisplay(100000), '100K+ APK');
  assert.equal(formatTotalBuildDisplay(1250000), '1.2M+ APK');
});

test('index.html has landing & Settings Total Build elements, verification tag, and Firebase CSP directives', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="landingTotalBuildVal"/);
  assert.match(html, /id="settingsTotalBuildVal"/);
  assert.match(html, /name="google-site-verification"\s+content="x4_sAY-6XVHu6yitlwlRYhywitxzLvqx5VQp5LUTu6I"/);
  assert.match(html, /https:\/\/www\.gstatic\.com/);
  assert.match(html, /https:\/\/\*\.googleapis\.com/);
  assert.match(html, /https:\/\/\*\.firebaseio\.com/);
  assert.match(html, /https:\/\/\*\.firebasedatabase\.app/);
  assert.doesNotMatch(html, /cloudfunctions\.net/);
  assert.match(html, /https:\/\/golden-ripsaw-449503-c9\.firebaseapp\.com/);
  assert.match(html, /https:\/\/www\.google-analytics\.com/);
});

test('Realtime Database rules and .firebaserc are configured for golden-ripsaw-449503-c9', () => {
  const rc = JSON.parse(readFileSync(new URL('../.firebaserc', import.meta.url), 'utf8'));
  assert.equal(rc.projects.default, 'golden-ripsaw-449503-c9');

  const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
  assert.equal(rules.rules['.read'], false);
  assert.equal(rules.rules['.write'], false);
  assert.equal(rules.rules.system.publicStats['.read'], true);
  assert.equal(rules.rules.system.publicStats['.write'], false);

  const statsSrc = readFileSync(new URL('../js/firebase-stats.js', import.meta.url), 'utf8');
  assert.doesNotMatch(statsSrc, /firebase-analytics\.js/);
  assert.doesNotMatch(statsSrc, /getAnalytics\s*\(/);
});

test('index.html exposes OpenGraph and Twitter large social preview image tags', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /property="og:image"\s+content="og-image\.png"/);
  assert.match(html, /property="og:image:secure_url"\s+content="og-image\.png"/);
  assert.match(html, /property="og:image:width"\s+content="1038"/);
  assert.match(html, /property="og:image:height"\s+content="545"/);
  assert.match(html, /name="twitter:card"\s+content="summary_large_image"/);
  assert.match(html, /name="twitter:image"\s+content="og-image\.png"/);
});

