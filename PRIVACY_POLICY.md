# Privacy Policy — Government Tenders & Services

**Effective Date:** December 2026  
**Application Name:** Government Tenders & Services  
**Package / Bundle Identifier:** `com.govttenders.services`

## 1. Independent App Disclaimer
**Government Tenders & Services** is an **independent** mobile utility built to help users browse public Indian government tenders, catalogues, and services and prepare bid documents privately on their device. It is **not affiliated with, endorsed by, or officially connected to** the Government e-Marketplace (GeM) or the Government of India.

Public procurement data is retrieved directly from official public endpoints on `gem.gov.in`, `bidplus.gem.gov.in`, and `mkp.gem.gov.in`.

---

## 2. Zero Data Collection & Zero Backend Storage
We do **not** operate a backend server that collects, stores, sells, or shares your personal or business information.

- **No account or sign-in inside the app:** We never request, store, intercept, or transmit GeM usernames, passwords, OTPs, or portal session cookies. All authenticated actions (login, OTP/MFA, KYC registration, bid submission) open directly in your device browser on official `*.gem.gov.in` pages.
- **100% On-Device Private Storage:** Any information you voluntarily save inside the app — including your Business Profile, watched/bookmarked tenders, Daily Radar keywords, bid checklists, and Company Document Vault files (such as GST, PAN, Udyam, Turnover, or ISO PDFs) — is stored **exclusively inside your phone's private app storage** (`AsyncStorage` and app-private file directories).
- **On-Device PDF Processing:** When you scan an official tender PDF or a company PDF inside the app, text extraction happens locally on your phone. Temporary copies of scanned tender PDFs are deleted immediately after extraction.
- **No Third-Party Analytics or Advertising SDKs:** The app contains no ad networks, tracking pixels, or behavioral telemetry SDKs.

---

## 3. Device Permissions & Why They Are Requested

| Permission | Platform | Purpose |
| :--- | :--- | :--- |
| **Internet** (`INTERNET`) | Android / iOS | Connects directly from your device to official public `*.gem.gov.in` endpoints to fetch live tenders, products, services, and documents. |
| **Notifications** (`POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `VIBRATE`) | Android / iOS | Optional. Delivers local Notification Center & Lock Screen alerts for your Daily Tender Radar keywords, closing-soon deadlines, and corrigenda — even when the app is closed. |
| **Biometrics** (`USE_BIOMETRIC`, `USE_FINGERPRINT`, Face ID) | Android / iOS | Optional. Used strictly on-device when you turn on **Biometric Vault Lock** to protect your local Company Document Vault. Biometric templates never leave your device's OS secure enclave. |
| **Camera & Photo Library** (`CAMERA`, Photo Library) | Android / iOS | Optional. Used only when you choose to attach local documents or inspection photos inside Document Preparation or Company Vault. |

We do **not** request GPS / location permissions.

---

## 4. Data Retention & Deletion
Because all saved preferences, bookmarks, profiles, and uploaded files reside strictly on your own device:
- You can remove individual files, bookmarks, or your Business Profile at any time inside the app.
- Clearing the app's storage in your phone's system settings or uninstalling **Government Tenders & Services** permanently deletes all locally stored data.

---

## 5. Third-Party Websites
Tapping external links to official government portals (`gem.gov.in`, `bidplus.gem.gov.in`, `mkp.gem.gov.in`, `ui.gem.gov.in`) leaves this app and opens those websites under their respective privacy policies and terms of service.

---

## 6. Children's Privacy
This application is a business and public-procurement productivity tool intended for adult professionals and organizations, and is not directed at children under 13.

---

## 7. Policy Updates & Support
We may update this Privacy Policy as features evolve. Updates will be published at this repository URL (`https://github.com/saitejagirada/GEM/blob/main/PRIVACY_POLICY.md`) with a revised effective date. For questions or support, please open an issue on the project repository at `https://github.com/saitejagirada/GEM/issues`.
