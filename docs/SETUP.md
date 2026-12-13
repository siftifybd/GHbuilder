# BD Tool (BDTOOL) — Complete Setup, Cloudflare Pages & APK Installation Guide

**BD Tool (BDTOOL)** — developed by **MD APON** — lets you convert any **Website URL**, **HTML code**, **ZIP file**, or **GitHub repository** into a release-signed **Android APK** (for direct phone installation) or **AAB** (for Google Play Store) directly from your browser with zero third-party backend servers.

All Android builds run inside your own GitHub account using **GitHub Actions** inside your **`BDTOOL`** repository.

---

## Before You Start

- **A free GitHub account** (https://github.com)
- **A browser** on Android or desktop (Chrome recommended)
- **An Android phone** to install and test your APK
- **Time required:** ~2 minutes for first-time setup, ~5–10 minutes per cloud build

> **Want to explore first without logging in?**  
> On the home screen, tap **Try Demo Workspace (No Token)** to test the live mobile preview, HTML Studio, Store Readiness Audit, and Android Studio `.zip` export immediately.

---

## Step 1: Open BD Tool & Choose Your Language

1. Open your deployed BD Tool app (`https://<cloudflare-project-name>.pages.dev`) or local server (`http://localhost:3000`).
2. At the top-right bar, select your preferred language (**English**, **বাংলা**, and 18 more languages).
3. Tap the Moon/Sun icon to toggle Light and Dark themes.

---

## Step 2: Create a GitHub Classic Token (One-Time Setup)

BD Tool uses a **GitHub Classic Personal Access Token** so your browser can set up your `BDTOOL` repository and run GitHub Actions directly via official `api.github.com`.

1. On the login card, tap **Create GitHub Classic Token** (opens GitHub with required scopes pre-selected).
2. Verify that **only these 2 permissions** are checked:
   - **`repo`** — Allows BD Tool to create/reuse your `BDTOOL` workspace, store APK releases, and optionally push public app repos.
   - **`workflow`** — Allows BD Tool to install and trigger the Android cloud compiler workflow via GitHub Actions.
3. Choose a **Token expiration** and click **Generate token**.
4. **Copy the generated token (`ghp_...`)** immediately.

> **Security note:** Your token stays in your browser and talks strictly to `api.github.com`. You can revoke it anytime from GitHub Settings.

---

## Step 3: Sign In & Auto-Provision Your `BDTOOL` Workspace

1. Paste your `ghp_...` token into **GitHub Classic Token**.
2. Under **Workspace repository visibility (`BDTOOL`)**, choose:
   - **Private (Recommended):** Keeps project configs, keystores, and builds private to your GitHub account.
   - **Public (Open Source):** Makes `BDTOOL` public with unlimited free GitHub Actions minutes.
3. Check **Remember on this device** only on your personal device.
4. Tap **Connect & Continue**.
5. BD Tool checks if `<your-username>/BDTOOL` already exists:
   - If it exists and is writable, BD Tool preserves your existing files and only installs/updates `.github/workflows/build-apk.yml`.
   - If it does not exist, BD Tool automatically creates `<your-username>/BDTOOL`, initializes `README.md`, and installs the workflow.

---

## Step 4: Create a New Project & Pick Your Source

1. From **Projects**, tap **+ New Project**.
2. Choose one of the **4 sources**:
   - **Website:** Paste any `https://` or `http://` URL.
   - **HTML code:** Write HTML/CSS/JS or start from 7 templates inside **Open HTML Studio**.
   - **ZIP file:** Upload a static web ZIP or Native Android/Flutter ZIP (large ZIPs split automatically).
   - **GitHub repo:** Select any repository, branch, and folder. For Native Android/Flutter projects, choose **Customize here in BD Tool** or **Already inside ZIP / Repo**.

---

## Step 5: Configure App Identity & Adaptive Icon

1. **App name:** Display name under the Android launcher icon (1–40 characters).
2. **Package name:** Reverse-domain ID (e.g. `com.bdtool.myapp` or `com.yourbrand.app`). Keep this unchanged for updates.
3. **Version name & Version code:** Start at `1.0.0` (`1`), and increment `Version code` (`2`, `3`, …) for updates.
4. **Adaptive Icon Studio:** Upload PNG/JPG/SVG/WebP and customize background, padding, and icon shape.

---

## Step 6: Design, Permissions & Pro Features

In **Design & Web**, configure status bar/splash colors, pull-to-refresh, fullscreen, **Browser-friendly User-Agent** (for Google Sign-In/payments), external link handling, **Extra in-app domains**, permissions, **Native Bottom Navigation Bar**, and optional `window.GHBridge` API / App Lock / Deep Links / OTA bundles / Custom CSS & JS.

---

## Step 7: Output Format, Signing & Build

In **Build & Sign**:
1. Pick **APK**, **AAB (Google Play Store)**, or **APK + AAB**.
2. Keep **Release** for production builds and optionally enable **R8 shrinking** and **CPU ABI splits**.
3. Keep **Auto Release Key** selected — BD Tool stores a persistent `.jks` keystore per package in `.ghbuilder/keys/` inside `BDTOOL`.
4. Tap **Store Check** (optional) and **Build Signed APK**.

---

## Step 8: Track & Install Your APK

1. Open **History** or **Store & Releases → Releases** (builds take ~5–10 minutes).
2. Download directly or scan **QR Install** on your Android device.
3. Install the `.apk` (enable **Allow from this source** if prompted; tap **More details → Install anyway** if Play Protect asks for self-signed APKs).

---

## Deploying BD Tool on Cloudflare Pages

1. Push the repository (`https://github.com/siftifybd/GHbuilder`) to GitHub (`main` branch).
2. In **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**, select the repository.
3. Configure build settings:
   - **Framework preset:** `None`
   - **Production branch:** `main`
   - **Root directory:** `/`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Deploy — your live site will be available at `https://bdtoolbox.pages.dev/` and the Admin Panel at `https://bdtoolbox.pages.dev/admin`.
5. For complete Firebase (`golden-ripsaw-449503-c9`) Authentication, Realtime Database rules, App Check, and First Super Admin manual setup instructions, see **[`docs/FIREBASE_AND_CLOUDFLARE_SETUP.md`](./FIREBASE_AND_CLOUDFLARE_SETUP.md)**.

---

## Troubleshooting

| Issue | Solution |
| --- | --- |
| *"Missing workflow permission"* | Update your Classic Token on GitHub with both **`repo`** and **`workflow`** checked. |
| GitHub API rate limit error | Wait until the reset timer shown in the error notice or switch to an authenticated token. |
| Download link shows `404` | When `BDTOOL` is Private, use **Download via API** in BD Tool or sign in to GitHub in your browser. |
| App installed, but old changes still show | Reload BD Tool to refresh cached assets, and bump **Version code** before rebuilding. |
| Update fails to install over v1 | Keep the exact **Package name** and the same saved **Release Key** (`.jks`). |

---

# BD Tool (BDTOOL) — সম্পূর্ণ সেটআপ, Cloudflare Pages ও APK ইন্সটল গাইড

**BD Tool (BDTOOL)** — ডেভেলপার **MD APON** — এর মাধ্যমে কোনো মধ্যবর্তী সার্ভার ছাড়াই যেকোনো **ওয়েবসাইট URL**, **HTML কোড**, **ZIP ফাইল** অথবা **GitHub রিপোজিটরি** থেকে সরাসরি আপনার নিজের GitHub অ্যাকাউন্টের **`BDTOOL`** রিপোতে রিলিজ-সাইন্ড **Android APK** এবং Google Play Store-এর **AAB** তৈরি করা যায়।

## ধাপ ১: BD Tool ওপেন করুন ও ভাষা বাছুন

1. ব্রাউজারে BD Tool (`https://<cloudflare-project-name>.pages.dev` বা লোকাল `http://localhost:3000`) ওপেন করুন।
2. ডান পাশের ড্রপডাউন থেকে **বাংলা** বা পছন্দের ভাষা বাছুন।

## ধাপ ২: GitHub Classic Token তৈরি করুন (শুধু প্রথমবার)

1. **"GitHub Classic Token তৈরি করুন"** বাটনে চাপুন।
2. নিশ্চিত করুন **`repo`** এবং **`workflow`** — এই ২টি পারমিশন টিক দেওয়া আছে।
3. টোকেন তৈরি করে (`ghp_...`) কপি করুন।

## ধাপ ৩: লগইন করুন ও `BDTOOL` ওয়ার্কস্পেস সেটআপ করুন

1. টোকেন পেস্ট করে **`BDTOOL` দৃশ্যমানতা (Private বা Public)** বাছুন এবং **সংযুক্ত করুন ও এগিয়ে যান** চাপুন।
2. আপনার অ্যাকাউন্টে `BDTOOL` রিপো আগে থেকে থাকলে BD Tool আগের ফাইলগুলো অক্ষত রেখে শুধু `.github/workflows/build-apk.yml` সেটআপ করবে; আর না থাকলে স্বয়ংক্রিয়ভাবে **`BDTOOL`** রিপো তৈরি করে নেবে।

## ধাপ ৪–৮: প্রজেক্ট তৈরি, ডিজাইন, বিল্ড ও ইন্সটল

- **প্রজেক্টস → + নতুন প্রজেক্ট** থেকে ওয়েবসাইট, HTML, ZIP বা GitHub রিপো বাছুন।
- **প্যাকেজ নাম** (`com.bdtool.*` বা নিজস্ব ডোমেইন) ও আইকন ঠিক করুন।
- **অটো রিলিজ কী** রাখলে প্রতিটি প্যাকেজের `.jks` কী আপনার `BDTOOL` রিপোর `.ghbuilder/keys/` ফোল্ডারে সেভ থাকে।
- **Signed APK বানান** চাপার ৫–১০ মিনিট পর **ইতিহাস** বা **QR ইনস্টল** থেকে APK/AAB ডাউনলোড করুন।

## Cloudflare Pages-এ ডিপ্লয়মেন্ট

1. Cloudflare Pages-এ Git রিপোজিটরি যুক্ত করুন (`main` ব্রাঞ্চ)।
2. **Framework preset:** `None`, **Build command:** `npm run build`, **Build output directory:** `dist`, **Root directory:** `/` সেট করে ডিপ্লয় করুন।
3. ডিপ্লয় শেষে সাইটটি `https://<cloudflare-project-name>.pages.dev` ঠিকানায় লাইভ হবে।

---

*Attribution: BD Tool is a customized and rebranded project developed by MD APON, based on the original MIT-licensed GHbuilder project.*
