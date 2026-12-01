# Government Tenders & Services

[![Build Android APK & iOS IPA](https://github.com/saitejagirada/GEM/actions/workflows/build-mobile-artifacts.yml/badge.svg)](https://github.com/saitejagirada/GEM/actions/workflows/build-mobile-artifacts.yml)
[![Tests Passing](https://img.shields.io/badge/tests-192%20passed%20(38%20suites)-0B7A3B)](https://github.com/saitejagirada/GEM)
[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20iOS%20(Expo%2051%20%2F%20RN%200.74)-0A0A0A)](companion_app/package.json)
[![Architecture](https://img.shields.io/badge/architecture-Direct%20Phone%20%E2%86%94%20GeM%20(Zero%20Backend)-F58220)](SYSTEM_DESIGN.md)

An **independent** mobile companion application (no affiliation with GeM or the Government of India) for discovering public Indian government tenders, catalogues, and services sourced directly from public endpoints on **[gem.gov.in](https://gem.gov.in)**.

Built with **React Native, Expo, and TypeScript**, the app communicates **directly from the user's phone to official GeM public endpoints** (`bidplus.gem.gov.in` and `mkp.gem.gov.in`) with **zero custom backend server required**, **zero stored GeM credentials**, on-device PDF tender intelligence, real Android/iOS OS Notification Center alerts, and verified handoffs to official `*.gem.gov.in` portals for authenticated bidding and submissions.

---

## Documentation Suite (5 Files)

| Document | Purpose |
| :--- | :--- |
| **[README.md](README.md)** | Product overview, how the app works, feature guide, official GeM design system, and local quick start. |
| **[SYSTEM_DESIGN.md](SYSTEM_DESIGN.md)** | End-to-end architecture, Mermaid diagrams, 5-tab navigation shell, on-device PDF/eligibility engines, OS background alerts, and startup performance design. |
| **[API.md](API.md)** | Exact live `bidplus.gem.gov.in` and `mkp.gem.gov.in` public endpoints, request/response contracts, official portal handoff URLs, and optional Flask REST API reference. |
| **[BACKEND.md](BACKEND.md)** | On-device persistence architecture (all `AsyncStorage` schemas & `expo-file-system` directories) plus the optional Python Flask + PostgreSQL/Supabase ingestion module. |
| **[DEPLOYMENT.md](DEPLOYMENT.md)** | Production release runbook for Google Play Store & Apple App Store, signing, CI/CD pipelines, permissions, security/compliance posture, and release verification gates. |

---

## How the App Works

```mermaid
flowchart LR
    Phone["GeM Mobile Companion\n(Android & iOS)"]
    BidPlus["bidplus.gem.gov.in\nLive Bids, RAs, Corrigenda & PDFs"]
    MKP["mkp.gem.gov.in\nProducts, Services & Registered Sellers"]
    Local["On-Device Engine\nPDF Parser · Eligibility Shield\nCompany Vault · Provider Disk Cache"]
    OSNotif["Android / iOS OS\nNotification Center & Background Fetch"]
    Portal["Official *.gem.gov.in Browser\nLogin, OTP/MFA, Upload & Final Bid"]

    Phone <-->|"Direct HTTPS (No middleware)"| BidPlus
    Phone <-->|"Direct HTTPS (No middleware)"| MKP
    Phone <-->|"100% Private Local Storage"| Local
    Phone -->|"Scheduled Alarms & BG Sync"| OSNotif
    Phone -.->|"Verified Portal Handoff"| Portal
```

1. **Direct Public Discovery (Zero Login, Zero Middleware):** Your phone performs the public CSRF/session handshake directly with `bidplus.gem.gov.in` and queries live public APIs on `mkp.gem.gov.in`. No intermediate backend server sits between the vendor and GeM.
2. **On-Device Intelligence & Document Preparation:** Official GeM bid PDFs are read locally in-app and parsed on-device (capped at 12 MB, temporary copies automatically deleted) to extract financial terms, eligibility thresholds, ATC clauses, and document checklists without uploading sensitive company files anywhere.
3. **Proactive Background Tracking:** Saved business keywords and watched tenders run through **My Daily Tender Radar**, delivering real Android/iOS Notification Center and Lock Screen alerts (new matches, 24h/3h closing alarms, corrigenda, and daily morning briefs) even when the app is closed.
4. **Verified Official GeM Handoff:** All authenticated actions — buyer/seller login, OTP/MFA, KYC registration, final bid submission, and reverse auction placement — hand off cleanly to verified `*.gem.gov.in` URLs. The app never asks for or stores GeM passwords, OTPs, or session cookies.

---

## Core Production Features

### 1. Five-Tab Navigation Shell
- **Home (`HomeScreen`)**: Personalized procurement hub featuring **Watched Tenders** (live countdowns, corrigendum indicators, 1-tap calendar reminders), **My Daily Tender Radar** (up to 6 private on-device keywords with real OS phone alerts), quick search across Products/Services/Bids/Contracts, popular GeM categories, and latest live opportunities.
- **Search (`MarketplaceScreen` + `ServiceDetailModal`)**: Dual **Products** and **Services** catalog backed by live `mkp.gem.gov.in` search, 380+ official GeM Services with SLA/STC parameters, side-by-side product comparison (`ProductCompareModal`), and a **persistent on-device Service Provider disk cache** that searches thousands of registered providers instantly and only refetches on cache miss or manual refresh.
- **Bids (`BidsHubScreen` + `BidInspectorScreen`)**: Live public tender stream across **Ongoing**, **Live RA**, **Railways**, **Closed**, and **Cancelled** lifecycle buckets with Goods/Services/BOQ/Custom filters, high-value toggle, large native in-app PDF reader (`BidDocumentViewer`), and one-tap bookmarking.
- **Auctions (`AuctionsHubScreen` + `ReverseAuctionScreen`)**: Live Reverse Auctions discovery with parent-bid linkage, countdown timers, and official portal handoff for authenticated bid placement.
- **User Account (`MoreProfileScreen` + `SavedBookmarksScreen`)**: Animated profile icon, **Saved Bookmarks Review** (structured schema automatically categorizing saved tenders into **Open** vs **Closed/Cancelled** with live status refresh and one-tap closed cleanup), **Reusable Company Vault**, **My Business Profile**, **English / हिन्दी** language switcher, **Light / Dark Mode**, and **Text Size (`S` / `M` / `L`, defaulting to `Medium`)**.

### 2. Vendor Decision & Bid-Prep Toolkit (100% On-Device)
- **Zero-Server PDF Deconstructor (`GemPdfExtractor` + `LocalPdfScanner`)**: Extracts estimated value, EMD/ePBG, MSE/Startup exemptions, Make in India class, turnover, experience, delivery days, BOQ items, consignee states, and required documents strictly from official GeM PDFs — never fabricating unstated fields.
- **Pre-Bid Disqualification Shield (`DisqualificationShieldEngine`)**: Cross-checks your private **Business Profile** (turnover, MSE/Udyam, Startup, MII class, experience, OEM status) and **Company Document Vault** against a tender's extracted rules to surface pass/warn/blocker flags before investing time.
- **ATC Trap Analyzer & PDF Keyword Search (`AtcTrapAnalyzer`)**: Flags high-risk Additional Terms & Conditions (penalties/LD, sample submission, warranty/AMC, payment milestones, OEM/MAF traps, inspection requirements) and supports instant keyword search inside the extracted PDF text.
- **Reusable 7-Slot Company Document Vault (`CompanyDocLockerService` + `CompanyDocExtractor`)**: Store GST, PAN, Udyam/MSE, 3-Year Turnover/UDIN, Past CRACs, ISO/BIS, and Bank Mandate once privately on-device with automatic fact extraction, expiry alerts, and automatic checklist matching for every tender in **Document Preparation (`MyWorkScreen`)**.
- **Bid Margin & RA Floor Calculator (`BidMarginCalculator`)**: Computes break-even cost, official GeM transaction fee slabs, GST, opening quote, and safe Reverse Auction floor without fabricating unit costs.
- **Live Corrigenda & Buyer Q&A Viewer (`CorrigendumViewerService`)**: Fetches official amendments, ATC HTML clauses, and buyer representation responses directly from `bidplus.gem.gov.in`.
- **Role-Specific WhatsApp Briefs (`WhatsAppBriefBuilder`)**: Generates structured, verified-URL handoff briefs for **Partners**, **OEMs (MAF/Quotes)**, and **CAs (Turnover/UDIN)**.
- **Real OS Notification Center Alerts (`NativeDailyNotifications`)**: Android `HIGH`-importance Notification Channel (`gem-daily-tracker`) + iOS `UNUserNotificationCenter` + background fetch (`gem-daily-radar-background-fetch`) delivering alerts outside the app even when closed.

---

## Visual Design System

The app uses an **Official GeM Portal Design System** defined in [`companion_app/theme/designTokens.ts`](companion_app/theme/designTokens.ts) and [`companion_app/theme/ThemeContext.tsx`](companion_app/theme/ThemeContext.tsx), with full **Light Mode** and **Dark Mode** parity:

| Token | Light Mode | Dark Mode | Role |
| :--- | :--- | :--- | :--- |
| `primary` | `#0B4F71` | `#6FB0D0` | Ashoka Navy / GeM Government Blue |
| `saffron` | `#F58220` | `#F6A24A` | National Saffron Accent |
| `emerald` / `success` | `#0B7A3B` | `#65C58A` | Verified / Live Status Emerald |
| `crimson` / `danger` | `#B3261E` | `#F28B82` | Urgent Closing / Blocker Alert |
| `background` | `#F3F5F7` | `#172127` | High-legibility Canvas |
| `surface` | `#FFFFFF` | `#202D35` | Information-First Cards & Headers |
| `touchTargetMin` | `44 dp` | `44 dp` | Ergonomic Minimum Hit Target |

---

## Repository Layout

```text
.
├── README.md                  # Product overview & quick start (this file)
├── SYSTEM_DESIGN.md           # Mobile architecture, engines & performance design
├── API.md                     # Direct GeM public endpoints & optional REST API
├── BACKEND.md                 # On-device persistence & optional Flask/Supabase pipeline
├── DEPLOYMENT.md              # Production Play Store / App Store release & CI/CD guide
├── companion_app/             # Production React Native + Expo mobile app (Android & iOS)
│   ├── App.tsx                # Root shell, lazy keep-alive 5-tab nav & modal routing
│   ├── app.json               # Expo config, permissions, icons & notification plugin
│   ├── screens/               # 16 production screens (Home, Marketplace, Bids, Auctions, User Account, ...)
│   ├── components/            # 13 modular UI components (DealSheet, Shield, Margin, Notifications, ...)
│   ├── services/              # 32 on-device TypeScript services (Direct GeM clients, PDF, Radar, Vault, OS Notifs)
│   ├── theme/                 # Locked design tokens + Light/Dark + S/M/L + EN/हिन्दी ThemeContext
│   ├── utils/                 # Indian currency/date formatters & network reachability probes
│   └── tests/                 # 36 unit test suites (183 tests via node:test)
├── backend/                   # Optional Flask ingestion & analytics API + Supabase schema
└── .github/workflows/         # Automated Android APK & iOS IPA CI/CD pipelines
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `20+` (LTS 22 recommended; Node `--experimental-strip-types` is used for tests)
- **npm** `10+`
- **Android Studio / JDK 17** (for local Android emulator builds) and/or **Xcode 16+** (for iOS builds)

### Run & Verify the Mobile App
```bash
cd companion_app
npm install --legacy-peer-deps

# 1. TypeScript strict verification (0 errors)
npm run typecheck

# 2. Run all 183 unit tests across 36 suites
npm test

# 3. Start Metro dev server (Android / iOS)
npm start
```

### Verify Production Bundles Locally
```bash
cd companion_app
npx expo export:embed --platform android --dev false --entry-file index.js \
  --bundle-output /tmp/index.android.bundle --assets-dest /tmp/android-assets

npx expo export:embed --platform ios --dev false --entry-file index.js \
  --bundle-output /tmp/main.jsbundle --assets-dest /tmp/ios-assets
```

---

## License

Apache License 2.0. See [LICENSE](LICENSE).
