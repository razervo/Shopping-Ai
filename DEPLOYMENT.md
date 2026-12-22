# Shopping Hisab — Free Unlimited Users, Google Drive Sync, Cloudflare & Android APK Guide

This repository is configured to run **Shopping Hisab** at **₹0 backend storage cost** for unlimited users:
- **Zero-Login Free Device Mode**: Works offline immediately via browser **IndexedDB**.
- **Google Sign-In + User's Own Google Drive**: All lists, trips, bills, price history, and receipt photos live inside each user's own Google Drive (`Shopping Hisab/shopping-hisab-data.json`) using the limited `drive.file` scope. Firebase is used strictly for **Authentication** (free unlimited tier).
- **Local-First Hinglish Parser**: Common Hindi/English grocery inputs (`atta 5kg`, `aadha kilo cheeni`, `2 litre doodh`) parse instantaneously on-device with zero AI quota usage, falling back to Gemini only for tricky prose, handwritten photos, or bill OCR.

---

## 1. Push to Your Existing GitHub Repo
Use the **GitHub button** in AI Studio (or push locally to your repository's `main` branch).
- Note: Because GitHub blocks web OAuth tokens from creating `.github/workflows/*` directly, the workflow template is saved at `ci/deploy-and-build-apk.yml`. After pushing, either open GitHub → **Actions → set up a workflow yourself** and paste `ci/deploy-and-build-apk.yml` into `.github/workflows/deploy-and-build-apk.yml`, or run locally:
  ```bash
  mkdir -p .github/workflows && mv ci/deploy-and-build-apk.yml .github/workflows/ && git add -A && git commit -m "Enable CI" && git push
  ```

---

## 2. Deploy to Cloudflare Workers (Free Tier)
1. Install dependencies & log in once locally (or configure GitHub Secrets for auto-deploy):
   ```bash
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   ```
2. Deploy manually:
   ```bash
   npm run deploy:cloudflare
   ```
   Or add **GitHub Repository Secrets** for automatic deploys on every push to `main`:
   - `CLOUDFLARE_API_TOKEN` (Cloudflare Workers Edit permission)
   - `CLOUDFLARE_ACCOUNT_ID`
   - Also run `npx wrangler secret put GEMINI_API_KEY` once against your `shopping-hisab` Worker.

---

## 3. Publish Google Cloud OAuth & Firebase Authorized Domains
Before external users sign in with Google & Google Drive:
1. **Firebase Console** (`shopping-hisab-f5002` -> Authentication -> Settings -> Authorized domains):
   Add your Cloudflare domain, e.g. `shopping-ai.hasimabd13.workers.dev` (and any custom domain).
2. **Google Cloud Console** -> APIs & Services -> OAuth Consent Screen:
   - Add your Cloudflare domain to **Authorized domains**.
   - Set **Privacy Policy URL** to `https://<your-domain>/privacy` and **Terms URL** to `https://<your-domain>/terms` (both routes are served natively by the app).
   - Switch **Publishing status** from **Testing** to **In Production** (note: `drive.file` is non-sensitive / app-created files only, avoiding heavy third-party CASA audit costs).

---

## 4. Build the Signed Android APK (Zero Local Android Studio Needed)
Pushing to `main` (or manually running **Actions → Build, Deploy Cloudflare & Android APK**) automatically builds:
- `app-release-signed.apk` (installable Android APK)
- `app-release-bundle.aab` (Google Play App Bundle)
- `assetlinks-generated.json` (containing your APK's `SHA-256` fingerprint)

### First Testing APK (Zero Setup)
If `SIGNINGKEY_BASE64` is not yet set in GitHub Secrets, the workflow automatically generates a temporary RSA signing keystore so you can immediately download and install `app-release-signed.apk` from the **`shopping-hisab-android`** workflow artifact.

### Production / Play Store Signing & Fullscreen Mode (No Browser Bar)
1. Generate a permanent signing keystore once on any machine with Java (`keytool`):
   ```bash
   keytool -genkey -v -keystore android.keystore -alias shoppinghisab -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Print its **SHA-256 fingerprint**:
   ```bash
   keytool -list -v -keystore android.keystore -alias shoppinghisab
   ```
3. Copy that `SHA256` fingerprint (or copy it from `assetlinks-generated.json`) into `/public/.well-known/assetlinks.json`, update `twa-manifest.json`'s `host` if using a custom domain, and push to `main` so `https://<your-domain>/.well-known/assetlinks.json` is live.
4. Save your keystore in **GitHub Repository Secrets**:
   - `SIGNINGKEY_BASE64`: `base64 -w 0 android.keystore` (Linux) or `base64 -i android.keystore | pbcopy` (macOS)
   - `KEYSTORE_PASSWORD`
   - `KEY_ALIAS`: `shoppinghisab`
   - `KEY_PASSWORD`
   - Repository **Variable** `APP_DOMAIN` (optional, defaults to `shopping-ai.hasimabd13.workers.dev`)
5. Open **GitHub → Actions → Build, Deploy Cloudflare & Android APK** and download **`shopping-hisab-android`** from the workflow artifacts.
