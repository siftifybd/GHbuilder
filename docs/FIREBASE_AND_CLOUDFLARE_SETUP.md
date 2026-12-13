# BDTOOL — Firebase Auth + Realtime Database & Cloudflare Pages Setup Guide

This guide covers configuring Firebase project **`golden-ripsaw-449503-c9`** for **BD Tool (BDTOOL)** using **Firebase Authentication + Firebase Realtime Database + RTDB Security Rules + Cloudflare Pages + GitHub Actions** — with **NO Cloud Functions** and **NO Firebase Storage**.

---

## 1. Architecture Summary

- **Frontend Hosting:** Cloudflare Pages (`https://bdtoolbox.pages.dev/`)
- **Admin Panel Route:** `https://bdtoolbox.pages.dev/admin`
- **Database & Rules:** Firebase Realtime Database (`https://golden-ripsaw-449503-c9-default-rtdb.firebaseio.com`) enforced by `database.rules.json`
- **Authentication:** Firebase Authentication (Google, Email/Password, GitHub OAuth) + Direct GitHub Classic Personal Access Token (`api.github.com`)
- **Android Builds & Artifacts:** User-owned GitHub repositories (`BDTOOL`) + GitHub Actions (`template/build-apk.yml`) + GitHub Releases (no Firebase Storage)
- **Admin Authorization:** Database-backed under `/admins/{firebaseUid}` (no Firebase Custom Claims)

---

## 2. Firebase Console Setup (`golden-ripsaw-449503-c9`)

1. Open [Firebase Console](https://console.firebase.google.com/) and select project **`golden-ripsaw-449503-c9`**.
2. Go to **Authentication → Sign-in method** and enable:
   - **Google** (for User Google Login & Admin Google Login on `/admin`)
   - **Email/Password** (for Admin login on `/admin`)
   - **GitHub** (for User GitHub OAuth identity login on `/`)
3. Copy Firebase's GitHub OAuth callback URL (`https://golden-ripsaw-449503-c9.firebaseapp.com/__/auth/handler`).
4. Under **Authentication → Settings → Authorized domains**, add:
   - `bdtoolbox.pages.dev`
   - `localhost` (for local testing)
5. Go to **Realtime Database** and ensure your RTDB instance is active (`https://golden-ripsaw-449503-c9-default-rtdb.firebaseio.com`).
6. Deploy the security rules from `database.rules.json`:
   ```bash
   firebase login
   firebase deploy --only database
   ```
7. *(Recommended)* Go to **App Check** → register your web app with **reCAPTCHA v3 / Enterprise**, and set `DEFAULT_APP_CHECK_SITE_KEY` in `js/firebase-config.js` (or inject `window.__BDTOOL_APP_CHECK_SITE_KEY__`).

---

## 3. Manual First Super Admin Setup (Owner Only)

There is no public Admin registration endpoint or self-promotion feature. Establish the first `super_admin` manually in Firebase Console:

1. Create or sign in to your owner Firebase account (via **Google** or **Email/Password** with a **verified email address**).
2. In **Firebase Console → Authentication → Users**, copy your **User UID** and verified **Email**.
3. Open **Firebase Console → Realtime Database → Data**.
4. Add `/admins/<OWNER_UID>` with the exact structure:
   ```json
   {
     "email": "your-verified-owner-email@example.com",
     "displayName": "Owner Super Admin",
     "role": "super_admin",
     "status": "active",
     "createdAt": 1765600000000
   }
   ```
5. Open `https://bdtoolbox.pages.dev/admin` and sign in with that Google or verified Email/Password account.
6. After bootstrap, only an active `super_admin` can add, promote, disable, or remove other Admins inside `/admin` (RTDB rules prevent disabling/demoting/removing your own active `super_admin` record so the last Super Admin is protected).

*(If using Email/Password for an Admin added in Firebase Console whose email is not yet verified, `/admin` provides a **Resend Verification Email** button because RTDB rules require `auth.token.email_verified === true`.)*

---

## 4. GitHub OAuth & Classic Token Setup

### A. GitHub OAuth App (Primary User Login via Firebase Auth)
1. Open [GitHub Developer Settings → OAuth Apps](https://github.com/settings/developers).
2. Set **Homepage URL** to `https://bdtoolbox.pages.dev`.
3. Set **Authorization callback URL** to `https://golden-ripsaw-449503-c9.firebaseapp.com/__/auth/handler`.
4. Copy the **Client ID** and **Client Secret** into **Firebase Console → Authentication → Sign-in method → GitHub**.
5. **Incremental Scope Model:**
   - Initial sign-in requests only the minimum `read:user` identity scope.
   - BDTOOL retrieves the GitHub OAuth `accessToken` in memory via `GithubAuthProvider.credentialFromResult(cred)` and verifies actual `x-oauth-scopes` against `api.github.com/user`.
   - From **Settings → GitHub OAuth Scopes & Operations** (or the workspace banner), users can grant **Public + Actions** (`public_repo, workflow`) or **Full Private + Actions** (`repo, workflow`) via Firebase re-consent (`reauthenticateWithPopup` / `linkWithPopup`).
   - Because GitHub OAuth tokens are never saved in Firebase RTDB or `localStorage`, Firebase restores identity across a full page reload, and 1-click re-consent refreshes the in-memory OAuth token for builds.

### B. GitHub Classic Personal Access Token (Alternative Connection)
Users can alternatively connect directly against `api.github.com` using a **Classic PAT (`ghp_...`)** with **`repo`** (or **`public_repo`**) and **`workflow`** scopes.
- Both OAuth access tokens and Classic PATs are held strictly in browser memory (`Map`) for the active tab and are never stored in `localStorage`, `sessionStorage`, RTDB, or logs.

---

## 5. Honest Architectural Boundaries (No Cloud Functions / Storage)

Without Cloud Functions or another trusted server, the following boundaries are enforced explicitly:
1. **No Cross-Reload OAuth Token Persistence:** GitHub OAuth access tokens are not stored in RTDB or `localStorage`. After a full page reload, Firebase restores user identity (`auth.currentUser`), and Settings clearly shows **Identity Only (No Token)** until 1-click GitHub re-consent or Classic PAT entry.
2. **No Classic Token → Firebase Custom Token Minting:** Creating a Firebase Custom Token requires a server-side private key. Classic Token mode verifies directly with `api.github.com` in memory; Firebase RTDB profile/project sync attaches automatically whenever the user also signs in with Firebase GitHub OAuth or Google.
3. **Client-Verified Auth Method Pre-Checks:** While RTDB Security Rules strictly block creating `/users/{uid}` when `registrationEnabled` is `false` or self-approving when `manualApprovalEnabled` is `true`, Firebase Auth itself cannot block creating an Auth credential before RTDB write without a Blocking Function / backend.


---

## 6. Cloudflare Pages Deployment Settings

- **Project name:** `bdtoolbox` (`https://bdtoolbox.pages.dev/`)
- **Production branch:** `main`
- **Root directory:** `/`
- **Build command:** `npm run build`
- **Build output directory:** `dist`

*(The build script copies `index.html`, `admin/`, `css/`, `js/`, `template/`, `sitemap.xml`, `robots.txt`, `_headers`, and PWA assets into `dist/`, while excluding `server.js`, `tests/`, `scripts/`, `docs/`, and `database.rules.json`.)*
