# Production Deployment, CI/CD & Security Runbook

This guide covers taking **GeM Mobile Companion** (`companion_app/`) to production on **Google Play Store (Android)** and **Apple App Store / TestFlight (iOS)**, including signing, CI/CD workflows, OS permissions, compliance guardrails, and mandatory pre-release verification.

> **Related Docs:** [README.md](README.md) · [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) · [API.md](API.md) · [BACKEND.md](BACKEND.md)

---

## 1. Current Build Identity (`companion_app/app.json`)

| Property | Value |
| :--- | :--- |
| **App Name** | `Government Tenders & Services` |
| **Slug** | `government-tenders-services` |
| **Version** | `2.1.0` |
| **Android Package / `versionCode`** | `com.govttenders.services` / `4` |
| **iOS Bundle ID / `buildNumber`** | `com.govttenders.services` / `4` |
| **Framework** | Expo `~51.0.0` · React Native `0.74.1` · React `18.2.0` · TypeScript `5.3` |

---

## 2. Automated CI/CD Pipelines (GitHub Actions)

The repository includes two workflows under `.github/workflows/`:

1. **[`build-mobile-artifacts.yml`](.github/workflows/build-mobile-artifacts.yml)** *(Primary Dual-Platform Pipeline)*:
   - Triggers on push to `main` touching `companion_app/**` or manual `workflow_dispatch` (`ad-hoc`, `development`, `app-store`, `enterprise`).
   - **Android job (`ubuntu-latest`, Node 22, Temurin JDK 17):** Installs deps, runs `npm run typecheck` + `npm test`, runs `npx expo prebuild --platform android --clean --no-install`, embeds offline JS bundle, builds APK, and stages `gem-companion-android.apk`.
   - **iOS job (`macos-15`, Xcode 16.x):** Auto-detects Apple signing secrets — builds a **signed IPA** when secrets are present or an unsigned sideloadable IPA otherwise.
2. **[`build-apk.yml`](.github/workflows/build-apk.yml)**: Standalone Android APK workflow publishing `gem-companion-standalone-apk`.

---

## 3. Production Store Release Checklist

Before submitting to **Google Play** or the **Apple App Store**, complete these production upgrades:

### 3.1 Android (Google Play Store)
1. **Generate a Production Upload Keystore (Keep Offline & Backed Up):**
   ```bash
   keytool -genkeypair -v -storetype PKCS12 \
     -keystore gem-companion-upload.keystore \
     -alias gem-upload-key -keyalg RSA -keysize 2048 -validity 10000
   ```
2. **Switch CI/Local Build to Production Upload Keystore (`bundleRelease` / `assembleRelease`):**
   - Without keystore secrets, CI builds a standalone Debug APK (`assembleDebug` with offline `index.android.bundle` embedded) so testers avoid debug-certificate Release warnings.
   - When Google Play upload keystore secrets are configured (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), CI automatically runs `./gradlew assembleRelease bundleRelease` to output both a signed Play Store `.aab` and a signed `.apk`.
   - *(Note on Android Target SDK: Expo 51 (`expo-modules-core`) natively targets SDK 34; upgrading to Expo 52+ is recommended before final Google Play submission when API 35 targeting is enforced.)*
3. **Bump Versioning:** Increment `expo.android.versionCode` and `expo.version` in `companion_app/app.json` for every store upload.
4. **Google Play Data Safety Declaration:**
   - Declare **No user data collected or shared with third-party servers** (all profiles, bookmarks, and compliance files stay local on-device).
   - Justify `POST_NOTIFICATIONS` (Daily Tender Radar & closing deadline alerts) and `CAMERA` (optional inspection photo attachment in local bid prep).

### 3.2 iOS (TestFlight & App Store Connect)
1. **Configure Required GitHub Repository Secrets:**
   - `IOS_P12_BASE64`: Base64-encoded Apple Distribution `.p12` certificate.
   - `IOS_P12_PASSWORD`: Export password for the `.p12`.
   - `IOS_PROVISIONING_PROFILE_BASE64`: Base64-encoded App Store / Ad-Hoc `.mobileprovision` profile matching `gov.gem.companion`.
   - `IOS_TEAM_ID`: 10-character Apple Developer Team ID.
2. **Trigger Signed Store Build:** Run `Build GeM Mobile Companion (iOS IPA + Android APK)` via `workflow_dispatch` with `ios_export_method = app-store`.
3. **Upload to App Store Connect:** Upload the resulting signed `.ipa` using Apple Transporter or `xcrun altool` / `xcrun notarytool` for TestFlight beta testing and App Review.
4. **Verify iOS Info.plist Disclosures** (already configured in `companion_app/app.json`):
   - `ITSAppUsesNonExemptEncryption: false`
   - `UIBackgroundModes: ["fetch"]` (for Daily Tender Radar background checks)
   - `NSCameraUsageDescription` & `NSPhotoLibraryUsageDescription`

---

## 4. Permissions & Native Plugin Audit

Configured in [`companion_app/app.json`](companion_app/app.json):

| Permission / Capability | Platform | Purpose |
| :--- | :--- | :--- |
| `INTERNET` | Android / iOS | Direct HTTPS calls to `bidplus.gem.gov.in` and `mkp.gem.gov.in`. |
| `POST_NOTIFICATIONS` | Android 13+ / iOS | Real OS Notification Center & Lock Screen delivery for Daily Tender Radar alerts. |
| `RECEIVE_BOOT_COMPLETED` | Android | Preserves scheduled closing-soon alarms & background fetch across device reboots. |
| `VIBRATE` | Android | Tactile alert pattern on high-priority tender notifications. |
| `UIBackgroundModes: ["fetch"]` | iOS | Periodic background tender & corrigendum checks when the app is closed. |
| `CAMERA` / Photo Library | Android / iOS | Optional local document & inspection photo attachment in Company Vault / Document Prep. |
| `USE_BIOMETRIC` / `USE_FINGERPRINT` | Android | Optional local device verification guardrails. |

---

## 5. Security, Privacy & Official GeM Compliance

Production releases must continuously satisfy these non-negotiable guardrails:

- **Zero Stored Credentials or OTPs:** The app never prompts for, stores, intercepts, or replays GeM usernames, passwords, OTPs, or authenticated session cookies.
- **Zero Automated Bid Placement:** Reverse auctions and tender submissions always open official `*.gem.gov.in` URLs in the user's browser so authentication and legal submission remain strictly inside GeM.
- **Zero Fabricated Tender Fields:** Financial values (Estimated Value, EMD, ePBG), eligibility rules, and document links are surfaced strictly from live GeM public APIs or on-device PDF extraction.
- **Zero Backend Data Leak Surface:** Sensitive vendor files (GST, PAN, Udyam, CA UDIN certificates, CRACs) remain solely inside the app's private device directory and are never uploaded to third-party storage.
- **Independent Companion Disclosure:** Clearly identify the application in Play Store / App Store listings as an independent productivity companion for public GeM data (not an official Government of India app) unless published under an official GeM partnership agreement.

---

## 6. Mandatory Pre-Release Verification Gate

Run and confirm **all 5 checks** before cutting any production release tag or store build:

```bash
cd companion_app

# 1. Zero TypeScript errors
npm run typecheck

# 2. All 183 unit tests passing across 36 suites (including design-token lock tests)
npm test

# 3. Clean Android production Metro bundle
npx expo export:embed --platform android --dev false --entry-file index.js \
  --bundle-output /tmp/release-check/index.android.bundle --assets-dest /tmp/release-check/android

# 4. Clean iOS production Metro bundle
npx expo export:embed --platform ios --dev false --entry-file index.js \
  --bundle-output /tmp/release-check/main.jsbundle --assets-dest /tmp/release-check/ios

rm -rf /tmp/release-check
```

### Physical Device / Emulator Smoke Checklist
- [ ] **Cold Start:** App opens cleanly in `< 1s` without splash hang, skipped frames, or JS errors.
- [ ] **Live Feeds:** Home, Marketplace (Products & Services), Bids (Ongoing / Live RA / Railways / Closed / Cancelled), and Auctions load live `*.gem.gov.in` data or honest retry states offline.
- [ ] **PDF Reader & Scanner:** Opening a bid PDF renders natively; running on-device scan extracts real fields and deletes temporary files.
- [ ] **Service Provider Cache:** Searching a large service (e.g., Facility Management) caches providers to disk and searches instantaneously on revisit.
- [ ] **User Account & Bookmarks:** Open/Closed Bookmark Review categorizes saved bids accurately; Light/Dark Mode, EN/हिन्दी, and S/M/L text scale persist across restart.
- [ ] **OS Notification Center:** Enabling Phone Alerts and triggering **Test Alert** delivers a real system notification outside the app (while on the phone Home screen / Lock screen) and tapping it opens the tender cleanly.
