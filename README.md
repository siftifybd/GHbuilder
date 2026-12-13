<h1 align="center">BD Tool (BDTOOL)</h1>

<p align="center">
  <b>Turn any website, HTML project, ZIP archive, or GitHub repository into a signed Android APK or Google Play AAB.</b><br>
  Cloud Android App Builder developed by <b>MD APON</b> — powered directly by your own GitHub Actions.
</p>

<p align="center">
  <a href="https://github.com/siftifybd/GHbuilder"><img src="https://img.shields.io/badge/GitHub-BDTOOL-2563eb?logo=github" alt="BD Tool Repository"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Platform-Android-3DDC84?logo=android&logoColor=white" alt="Android">
  <img src="https://img.shields.io/badge/Languages-20-orange" alt="20 languages">
</p>

<p align="center">
  <a href="#quick-start"><b>Quick Start</b></a> &nbsp;•&nbsp;
  <a href="#cloudflare-pages-deployment"><b>Cloudflare Pages Deploy</b></a> &nbsp;•&nbsp;
  <a href="https://github.com/siftifybd/GHbuilder/releases"><b>Releases</b></a> &nbsp;•&nbsp;
  <a href="docs/SETUP.md"><b>Setup Guide</b></a>
</p>

---

## Screenshots

<p align="center">
  <img src="Screenshot/Screenshot_1.jpg" width="220">
  <img src="Screenshot/Screenshot_2.jpg" width="220">
  <img src="Screenshot/Screenshot_3.jpg" width="220">
  <img src="Screenshot/Screenshot_4.jpg" width="220">
</p>

<p align="center">
  <img src="Screenshot/Screenshot_5.jpg" width="220">
  <img src="Screenshot/Screenshot_6.jpg" width="220">
  <img src="Screenshot/Screenshot_7.jpg" width="220">
  <img src="Screenshot/Screenshot_8.jpg" width="220">
</p>

---

## Why BD Tool?

- **Browser-Direct & Server-Free:** Runs statically on Cloudflare Pages (`https://<cloudflare-project-name>.pages.dev`) and communicates directly with official `api.github.com`.
- **Automatic `BDTOOL` Workspace:** Creates or reuses your own `BDTOOL` GitHub repository automatically (Private or Public) with zero duplicate repos.
- **Fast:** Typical Android APK and Google Play AAB builds finish in about 5 to 10 minutes on GitHub Actions.
- **Multilingual:** Supports 20 languages, including English, Bengali, Hindi, Spanish, Chinese, and Arabic (RTL).
- **Open Source:** MIT-licensed codebase customized and rebranded by **MD APON**.

---

## Features

### Build sources
- **Website to APK:** Convert any `https://` or `http://` site into a WebView-based Android app.
- **HTML to APK:** Write or paste HTML directly and test inside the isolated HTML Studio sandbox.
- **ZIP to APK:** Upload static web ZIPs or native Android/Flutter archives, automatically chunked for large uploads.
- **GitHub repository to APK:** Build native Android (Gradle/Kotlin), Flutter, Capacitor, React, Vite, or static web repositories.

### Navigation and behavior
- **Smart link routing:** Keeps your domain inside the app and opens external links in the system browser.
- **Domain allowlist:** Configure extra in-app domains for OAuth, CDNs, or checkout pages.
- **Pull-to-refresh** and **fullscreen mode**.
- **Offline caching** with `cache_first` strategy and over-the-air web bundle updates.

### Design & Store Readiness
- **Seven starter templates:** Bio Card, Small Business, Offline Notes, News Reader, Live Radio, Interactive Quiz, and Developer Portfolio.
- **Adaptive Icon Studio & Feature Graphic:** Generate 512x512 launcher icons and 1024x500 Play Store graphics.
- **Native bottom navigation:** Classic or floating pill style with Material icons.
- **Signed releases:** Persistent per-package `.jks` keystores inside `.ghbuilder/keys/` (plus custom keystore upload).
- **Pre-build audit & Developer files:** Generates `assetlinks.json`, `app-ads.txt`, Privacy Policy, Android Studio `.zip` export, and `.json` backups.
- **15-day Safe Archive:** Soft-deleted projects remain recoverable for 15 days.

### GHBridge JavaScript API
Call native Android features from your web pages when the bridge is enabled:

| Method | Description |
|---|---|
| `GHBridge.isNativeApp()` | Returns `true` inside a BD Tool app |
| `GHBridge.toast(message)` | Shows a native Android toast |
| `GHBridge.vibrate(ms)` | Triggers haptic feedback |
| `GHBridge.share(title, url)` | Opens the native share sheet |
| `GHBridge.openExternal(url)` | Opens a URL in the default browser |
| `GHBridge.notify(title, body)` | Posts a local notification |
| `GHBridge.setStatusBarColor(hex)` | Changes the status bar color |
| `GHBridge.isOnline()` | Checks network connectivity |
| `GHBridge.batteryLevel()` | Returns battery level from 0 to 100 |
| `GHBridge.torch(on)` | Turns the flashlight on or off |

---

## Quick Start

### Option 1: Use BD Tool Studio (no coding required)

1. Open your deployed BD Tool web app (`https://<cloudflare-project-name>.pages.dev`) or run locally.
2. Select **Try Demo Workspace**, or sign in with a GitHub Classic Token that has the `repo` and `workflow` scopes.
3. Choose **Private** or **Public** visibility — BD Tool checks for your `BDTOOL` repository or creates `BDTOOL` automatically, then installs `.github/workflows/build-apk.yml`.
4. Pick a source (Website, HTML, ZIP, or GitHub repo), customize design and permissions, and run **Store Check**.
5. Click **Build Signed APK** and download your APK or AAB from **History** or via QR code.

### Option 2: Use as a Reusable GitHub Action

Add **BDTOOL Android Build Action** to your repository workflow:

```yaml
name: Build Android App

on:
  workflow_dispatch:
  push:
    branches: [main]

jobs:
  android:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: siftifybd/GHbuilder@main
        with:
          app_name: "My Web App"
          package_name: "com.example.webapp"
          web_dir: "dist"
          output_format: "apk"
          build_variant: "release"
```

---

## Cloudflare Pages Deployment

BD Tool compiles a clean static bundle into `dist/` ready for Cloudflare Pages:

| Setting | Value |
|---|---|
| **Framework preset** | `None` |
| **Production branch** | `main` |
| **Root directory** | `/` |
| **Build command** | `npm run build` |
| **Build output directory** | `dist` |
| **Node.js version** | `22` (or default LTS) |
| **Hosted URL format** | `https://<cloudflare-project-name>.pages.dev` |

No Cloudflare secrets or backend database environment variables are required.

---

## Development

```bash
npm run check   # Validate JavaScript module syntax
npm run lint    # Validate server, build script, and JS modules
npm test        # Run unit tests (requires Node.js 22+)
npm run build   # Build & verify static dist/ output for Cloudflare Pages
npm start       # Serve locally at http://0.0.0.0:3000
```

For full setup instructions, see [docs/SETUP.md](docs/SETUP.md).

---

## Attribution & License

BD Tool is a customized and rebranded project developed by **MD APON**, based on the original MIT-licensed GHbuilder project.  
Distributed under the [MIT License](LICENSE).

<p align="center">
  © BD Tool — Developed by <b>MD APON</b><br>
  Repository: <a href="https://github.com/siftifybd/GHbuilder">github.com/siftifybd/GHbuilder</a>
</p>
