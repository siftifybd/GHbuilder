import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wf = readFileSync(new URL('../template/build-apk.yml', import.meta.url), 'utf8');

test('workflow is a dispatchable build with build_id and run_label inputs', () => {
  assert.match(wf, /workflow_dispatch:/);
  assert.match(wf, /build_id:/);
  assert.match(wf, /run_label:/);
  assert.match(wf, /run-name: \$\{\{ inputs\.run_label \|\| inputs\.build_id \}\}/);
});

test('secrets are never used in step if-conditions (only through env)', () => {
  assert.doesNotMatch(wf, /if:\s*secrets\./);
});

test('zip safety checks run before extraction', () => {
  const symCheck = wf.indexOf('stat.S_ISLNK');
  const writeCall = wf.indexOf('open(out_path');
  assert.ok(symCheck > 0 && writeCall > symCheck);
  assert.match(wf, /mode=native/);
  assert.match(wf, /mode=webview/);
});

test('cleanup runs even when the build fails', () => {
  assert.match(wf, /if: always\(\)/);
});

test('workflow uses dynamic Gradle version with AGP 9.x support and no broken setup-android@v3', () => {
  assert.doesNotMatch(wf, /setup-android@v3/);
  assert.match(wf, /gradle-version:\s*\$\{\{\s*steps\.toolchain\.outputs\.gradle_version\s*\}\}/);
  assert.match(wf, /9\.3\.1/);
});

test('workflow supports Google Play AAB output and package-name override', () => {
  assert.match(wf, /bundleRelease/);
  assert.match(wf, /OUTPUT_FORMAT/);
  assert.match(wf, /FORCE_PKG/);
  assert.match(wf, /USE_REPO_CONFIG/);
  assert.match(wf, /SHA256/);
  assert.match(wf, /\.ghbuilder-firebase/);
  assert.match(wf, /mapping\.txt/);
  assert.match(wf, /BUILD_VARIANT/);
  assert.match(wf, /assembleDebug/);
  assert.match(wf, /GHB_BUNDLE_TASK/);
  assert.match(wf, /-PghbNoAbiSplit=true/);
});

test('root reusable composite GitHub Action exposes inputs, outputs, and uses generateProject', () => {
  const actionYml = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
  assert.match(actionYml, /using:\s*['"]composite['"]/);
  assert.match(actionYml, /package_name:/);
  assert.match(actionYml, /output_format:/);
  assert.match(actionYml, /build_variant:/);
  assert.match(actionYml, /apk_path:/);
  assert.match(actionYml, /aab_path:/);
  assert.match(actionYml, /generateProject/);
  assert.match(actionYml, /keytool -genkeypair/);
  assert.match(actionYml, /-PghbNoAbiSplit=true/);
});

test('workflow seals offline assets with GHBuilderSeal.java before Gradle runs', () => {
  assert.match(wf, /GHBuilderSeal\.java/);
  assert.match(wf, /ghbuilder-vault-seal\.json/);
});

test('workflow names release APK and AAB as <AppName>-BDTOOL-<Version>', () => {
  assert.match(wf, /\{safe_name\}-BDTOOL-\{safe_ver\}/);
  assert.match(wf, /OUT_APK="\$RUNNER_TEMP\/\$\{OUT_BASE\}\.apk"/);
  assert.match(wf, /OUT_AAB="\$RUNNER_TEMP\/\$\{OUT_BASE\}\.aab"/);
  assert.match(wf, /refs\/ghbuilder\/build-\$BUILD_ID/);
  assert.match(wf, /bdtool-blobs:/);
});

test('workflow sets git author and committer identity before any git commit-tree or git commit', () => {
  assert.match(wf, /GIT_AUTHOR_NAME:\s*"ghbuilder-bot"/);
  assert.match(wf, /GIT_AUTHOR_EMAIL:\s*"ghbuilder-bot@users\.noreply\.github\.com"/);
  assert.match(wf, /GIT_COMMITTER_NAME:\s*"ghbuilder-bot"/);
  assert.match(wf, /GIT_COMMITTER_EMAIL:\s*"ghbuilder-bot@users\.noreply\.github\.com"/);

  const commitTreeIdx = wf.indexOf('git commit-tree');
  const firstConfigIdx = wf.indexOf('git config user.name');
  const firstEmailIdx = wf.indexOf('git config user.email');
  assert.ok(commitTreeIdx > 0);
  assert.ok(firstConfigIdx > 0 && firstConfigIdx < commitTreeIdx);
  assert.ok(firstEmailIdx > 0 && firstEmailIdx < commitTreeIdx);

  const cleanupIdx = wf.indexOf('Remove build sources from repository');
  const cleanupConfigIdx = wf.indexOf('git config user.name', cleanupIdx);
  const cleanupCommitIdx = wf.indexOf('git commit -q -m', cleanupIdx);
  assert.ok(cleanupIdx > 0 && cleanupConfigIdx > cleanupIdx && cleanupCommitIdx > cleanupConfigIdx);
});

