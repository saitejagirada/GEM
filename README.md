# Government Tenders & Services

[![Build Android APK & iOS IPA](https://github.com/saitejagirada/GEM/actions/workflows/build-mobile-artifacts.yml/badge.svg)](https://github.com/saitejagirada/GEM/actions/workflows/build-mobile-artifacts.yml)
[![Tests](https://img.shields.io/badge/tests-193%20passed%20(38%20suites)-0B7A3B)](companion_app/tests)
[![Stack](https://img.shields.io/badge/stack-React%20Native%20%7C%20Expo%2051%20%7C%20TypeScript-0A0A0A)](companion_app/package.json)

An independent mobile companion app for discovering public Indian government tenders, products, and services sourced directly from public endpoints on **[gem.gov.in](https://gem.gov.in)**.

> **Disclaimer:** Independent open-source project built by a solo student developer. Not affiliated with, endorsed by, or representing GeM (Government e-Marketplace) or the Government of India.

---

## Why I Built This

Most MSME sellers and small vendors browse tenders on their phones, where desktop portals and multi-page bid PDFs are hard to read quickly. This app explores a **zero-backend, privacy-first mobile experience** (`Phone ↔ GeM`) that makes public tender discovery and pre-bid document preparation faster on Android and iOS—while keeping all login, OTP, and bid submission strictly on official `*.gem.gov.in` pages.

---

## Key Features

- **Public Catalog & Services Search (`mkp.gem.gov.in`):** Live product search, 380+ GeM Services with SLA/STC parameters, side-by-side comparison, and a local on-device service-provider cache.
- **Tender & Auction Discovery:** Browse ongoing tenders, reverse auctions, railways, concluded, and cancelled bids with search, filters, countdowns, and one-tap watchlist bookmarking.
- **On-Device PDF & Eligibility Reader:** Downloads official bid PDFs locally (never uploaded to any server) to extract EMD, ePBG, turnover, experience, delivery days, BOQ quantities, and ATC risk clauses, plus native **Open With** support for `.xlsx`, `.docx`, `.csv`, `.zip`, and `.pdf` attachments.
- **Private Bid-Prep Workspace:** Reusable on-device Company Document Vault (with optional biometric lock), bid margin/RA floor calculator, and WhatsApp brief sharing for partners, OEMs, and CAs.
- **Official Portal Handoff:** Zero stored passwords, OTPs, or cookies. Login, registration, document uploads, and final bidding always open directly on official `*.gem.gov.in` URLs.

---

## Current Live Feed Status

| Source | Status in App | Notes |
| :--- | :--- | :--- |
| **`mkp.gem.gov.in`** (Products, Services, Sellers) | Live natively | Direct public HTTPS queries work end-to-end. |
| **`bidplus-global.gem.gov.in`** (Global Tenders) | Live natively | Accessible fallback feed (~34 public global tenders). |
| **`bidplus.gem.gov.in`** (National Bids & Live RAs) | Browser handoff | Currently protected by F5/Shape Security browser verification; this app never bypasses WAF/anti-bot checks and hands off cleanly to the official browser page. |

---

## Quick Start

**Prerequisites:** Node.js `20+` (LTS 22 recommended) and npm `10+`.

```bash
cd companion_app
npm install --legacy-peer-deps

npm run typecheck   # TypeScript check (0 errors)
npm test            # 193 unit tests across 38 suites
npm start           # Start Expo Metro dev server
```

---

## Documentation

- [companion_app/README.md](companion_app/README.md) — Mobile package structure and local build commands
- [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) — App architecture, navigation, and on-device engines
- [API.md](API.md) — Public GeM endpoint integration and portal handoff URLs
- [BACKEND.md](BACKEND.md) — Local storage schema and optional ingestion module
- [DEPLOYMENT.md](DEPLOYMENT.md) — Android APK/AAB, iOS IPA, signing, and CI/CD guide
- [PRIVACY_POLICY.md](PRIVACY_POLICY.md) — Data handling and privacy commitments

## License

Apache License 2.0. See [LICENSE](LICENSE).
