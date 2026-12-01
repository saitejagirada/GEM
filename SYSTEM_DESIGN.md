# System Design & Mobile Architecture

This document explains the end-to-end architecture, on-device intelligence engines, state/caching strategy, notification lifecycle, and startup performance design of the **GeM Mobile Companion** (`companion_app/`).

> **Related Docs:** [README.md](README.md) · [API.md](API.md) · [BACKEND.md](BACKEND.md) · [DEPLOYMENT.md](DEPLOYMENT.md)

---

## 1. Architectural Model: Pure Direct `Phone ↔ GeM` (Option 1)

The production mobile app follows a **zero-backend, direct-client architecture**:

- **Zero custom runtime server:** Every live screen communicates directly from the user's device to verified public `*.gem.gov.in` endpoints (`bidplus.gem.gov.in` and `mkp.gem.gov.in`).
- **Zero third-party vendor PII:** Business profiles, turnover figures, uploaded compliance PDFs (GST, PAN, Udyam, CA certificates, CRACs), watched tenders, and radar keywords stay 100% private in the device's app sandbox.
- **Zero credential handling:** Login, OTP/MFA, KYC registration, document upload, and bid placement never pass through app code — they hand off cleanly to official `*.gem.gov.in` browser sessions.
- **Honest states only:** Live screens never display static/mock/fixture tenders or fabricated financial values; network failures surface explicit retry/empty states.

```mermaid
flowchart TD
    subgraph UI["Presentation Layer (16 Screens · 13 Components)"]
        AppShell["App.tsx\nLazy Keep-Alive 5-Tab Shell + SubScreen Stack"]
        Home["HomeScreen\nWatchlist + Daily Radar + Quick Search"]
        Market["MarketplaceScreen + ServiceDetailModal\nProducts & 380+ GeM Services"]
        Bids["BidsHubScreen + BidInspectorScreen\nLive Bids · PDF Reader · Deal Sheet"]
        Auctions["AuctionsHubScreen + ReverseAuctionScreen\nLive Reverse Auctions"]
        Account["MoreProfileScreen + SavedBookmarksScreen\nUser Account · Bookmarks · Theme · Vault"]
        Work["MyWorkScreen + OfficialPortalScreen\nDoc Prep · Company Vault · Portal Handoff"]
    end

    subgraph Services["On-Device Domain Services (companion_app/services/)"]
        LiveSync["GeMLiveSyncService\nCSRF Handshake · Solr Query · Lifecycle"]
        Crawler["GeMClientCrawler & GeMServicesClient\nMKP Products · Services · Provider Disk Cache"]
        PdfEngine["LocalPdfScanner + GemPdfExtractor\nOn-Device PDF Text & Field Extraction"]
        Decision["DisqualificationShieldEngine · AtcTrapAnalyzer\nBidMarginCalculator · SimilarBidsService"]
        Radar["TenderRadarService\nKeywords · Watchlist · Bookmark Review Schema"]
        Vault["CompanyDocLockerService · CompanyDocExtractor\nBusinessProfileService · WorkspaceStorage"]
        Notif["DailyTrackerNotificationService\nNativeDailyNotifications (OS Alarms & BG Fetch)"]
    end

    subgraph Storage["Private Device Sandbox"]
        AS["AsyncStorage\n11 Versioned Keys"]
        FS["expo-file-system\nCompany Locker · Workspace · Provider Cache · Temp PDFs"]
        OS["Android AlarmManager / WorkManager\niOS UNUserNotificationCenter / BGAppRefreshTask"]
    end

    subgraph OfficialGeM["Official GeM Infrastructure (*.gem.gov.in)"]
        BidPlus["bidplus.gem.gov.in\nSolr Bid Feed · Corrigenda · Bid PDFs"]
        MKP["mkp.gem.gov.in\nProduct Search · Services API · Sellers"]
        PortalWeb["Official Authenticated Portal\nLogin · MFA · Submission"]
    end

    AppShell --> Home & Market & Bids & Auctions & Account & Work
    UI --> Services
    LiveSync & Radar --> BidPlus
    Crawler --> MKP
    PdfEngine --> BidPlus
    Work -.->|"External Verified Handoff"| PortalWeb
    Services --> AS & FS
    Notif --> OS
    OS -.->|"Headless BG Fetch"| Radar
```

---

## 2. Navigation & App Shell (`App.tsx`)

The root shell (`companion_app/App.tsx`) uses a lightweight, zero-overhead state navigator tuned for instant tab switching:

- **5 Fixed Bottom Tabs (`MainTab`)**: `HOME`, `SEARCH`, `BIDS`, `AUCTIONS`, `MORE` (labelled **User Account** with `AnimatedProfileIcon`).
- **Lazy Keep-Alive Mounting**: Tabs are mounted lazily upon first visit (`visitedTabs`) and kept mounted with `display: 'flex' | 'none'` thereafter. Returning to any visited tab is **0 ms** and preserves scroll position, loaded feeds, and filter state without paying startup mount cost for unvisited tabs.
- **Overlay Sub-Screens (`SubScreen`)**: `CATEGORIES`, `CONTRACTS`, `PORTFOLIO` (Document Preparation / Company Vault), `BOOKMARKS` (Saved Bookmarks Open/Closed review), `PORTAL`, `REG_BUYER`, `REG_SELLER`, and `HELP`.
- **Modal Inspection Layer**: `BidInspectorScreen` opens directly over the current tab/subscreen when tapping any tender card, quick-lookup result, or OS Notification Center alert.
- **Android Hardware Back Stack**: Deterministically unwinds `selectedBid` → `showLookupModal` → `subScreen` → `activeTab !== 'HOME'` → double-tap/confirmation exit.

---

## 3. Core On-Device Subsystems

### 3.1 Live Bid Sync & Lifecycle Reconciliation (`GeMLiveSyncService`)
- Performs an in-memory cached CSRF + cookie handshake (`SESSION_TTL_MS = 10 min`) against `https://bidplus.gem.gov.in/all-bids`, deduplicating concurrent handshake calls via `sessionPromise`.
- Queries `https://bidplus.gem.gov.in/all-bids-data` with automatic single retry on HTTP `403`/expired session and fallback to `bidplus-global.gem.gov.in/all-bids-data`.
- Dynamically reconciles every tender's lifecycle status (`ONGOING`, `BID_TO_RA`, `CLOSED`, `CANCELLED`, `AWARDED`) against the current UTC timestamp so expired bids never linger inside Ongoing lists.
- Publishes live updates via an in-memory listener bus (`subscribe`) to `App.tsx` and dependent views.

### 3.2 Products, Services & Persistent Service Provider Disk Cache (`GeMClientCrawler` + `GeMServicesClient`)
- **Products**: Queries `mkp.gem.gov.in/search?q=...` and XHR category endpoints to extract live catalog products, ratings, pricing, and verified GeM product links.
- **Services**: Streams 380+ official GeM services, SLA/STC specs, and core parameters from `mkp.gem.gov.in/cms/others/api/services`.
- **Cache-First Provider Search**: Large GeM services (e.g., Facility Management Manpower with 11,000+ registered providers) are persisted to disk in `gem-service-providers-v1/{serviceId}.json` via `expo-file-system` (with `AsyncStorage` fallback). Subsequent opens and searches read from the local disk cache in milliseconds and **only re-fetch from `mkp.gem.gov.in` when a searched provider is not found in the cache or when the user explicitly refreshes**.

### 3.3 On-Device PDF Extraction & Pre-Bid Intelligence
```mermaid
sequenceDiagram
    participant User
    participant Inspector as BidInspectorScreen
    participant Scanner as LocalPdfScanner
    participant GeM as bidplus.gem.gov.in
    participant Extractor as GemPdfExtractor
    participant Engines as Shield / ATC / Margin

    User->>Inspector: Tap "Scan Bid PDF"
    Inspector->>Scanner: scanBidDocument(bid)
    Scanner->>Scanner: Check LRU cache (max 25 bids)
    alt Cache Miss
        Scanner->>GeM: Download PDF (<= 12 MB cap, Cookie/Referer)
        Scanner->>Extractor: Inflate FlateDecode streams & extract text locally
        Scanner->>Scanner: Delete temporary PDF file immediately
        Scanner->>Scanner: Persist compact extracted summary to LRU cache
    end
    Scanner-->>Inspector: ExtractedBidFundamentals + searchable text
    Inspector->>Engines: Run DisqualificationShield + AtcTrapAnalyzer + Margin defaults
    Engines-->>User: Pass/Warn/Blocker verdict + ATC risk highlights
```

- **`LocalPdfScanner`**: Downloads official GeM bid PDFs (strictly bounded to 12 MB), parses PDF streams locally on-device, immediately deletes temporary downloaded PDF copies, and caches only compact extracted JSON summaries in a bounded **25-entry LRU store** (`@gem-mobile-companion/local-pdf-scan-v7`).
- **`GemPdfExtractor`**: Pure-TypeScript parser extracting EMD, ePBG %, estimated bid value, turnover requirements, past experience/performance %, MSE/Startup exemptions, Make in India class, delivery days, splitting, consignee states, BOQ items, and required documents. Missing fields remain `undefined` (never guessed).
- **`DisqualificationShieldEngine`**: Evaluates a vendor's saved `BusinessProfile` + `CompanyDocLocker` against extracted bid rules to produce clear `ELIGIBLE`, `BORDERLINE`, or `BLOCKED` verdicts with actionable remedies.
- **`AtcTrapAnalyzer`**: Scans extracted PDF text across 6 high-risk ATC buckets (penalties/LD, sample submission, OEM/MAF clauses, warranty/AMC, payment/CRAC terms, site inspection) and provides instant keyword snippet search.

### 3.4 Reusable Company Vault & Bid Preparation Workspace
- **`CompanyDocLockerService` & `CompanyDocExtractor`**: Manages 7 reusable compliance slots (`GST`, `PAN`, `UDYAM`, `TURNOVER`, `EXPERIENCE`, `ISO_QUALITY`, `BANK_MANDATE`). Selected files are copied into app-private `gem-company-locker/` storage, scanned locally for key facts (GSTIN, PAN, Udyam number, turnover figures, expiry dates), and automatically matched against every bid's required document checklist.
- **`WorkspaceStorage` & `WorkspaceService`**: Persists bid-specific attachments (`gem-workspace/`), manual checklist ticks, local preparation state, and official portal handoff audit logs (`handoffs` record only that the official bid page was opened, never falsely claiming upload/submission).

### 3.5 Daily Tender Radar, Saved Bookmarks Review Schema & Real OS Notifications
- **`TenderRadarService`**:
  - Stores up to 6 private user keywords and up to 40 watched/bookmarked tenders in `@gem-mobile-companion/tender-radar-v1`.
  - Queries GeM sequentially (1 polite request at a time) to avoid PHP `ci_session` lock timeouts on Android OkHttp, filtering out GeM full-text OR-search noise via token anchoring (`filterRelevantRadarBids`).
  - Exposes **`SavedBookmarksReviewSchema` (`schemaVersion: 2`)**: categorizes every saved bookmark into **`OPEN`** (urgent-first: `CLOSING_SOON`, `LIVE_RA`, `ONGOING`) vs **`CLOSED`** (`CLOSED`, `CANCELLED`), merges live portal updates & corrigendum flags, stamps `lastReviewedAtUtc`, and supports one-tap pruning of closed bookmarks.
- **`DailyTrackerNotificationService` & `NativeDailyNotifications`**:
  - Synthesizes prioritized conversational alerts (`CORRIGENDUM` > `CLOSING_SOON` > `NEW_MATCH` > `DAILY_DIGEST`).
  - Safely guards `expo-notifications`, `expo-task-manager`, and `expo-background-fetch` behind `expo-modules-core`'s `requireOptionalNativeModule(...)` before lazy `require(...)` so the app never crashes on runtimes lacking native notification modules.
  - Registers Android `HIGH`-importance Notification Channel `gem-daily-tracker` + OS Background Fetch task `gem-daily-radar-background-fetch` (~30 min interval, `stopOnTerminate: false`, `startOnBoot: true`).
  - Schedules up to 6 soonest 24h/3h closing-soon alarms plus a daily 9:00 AM Radar check with lightweight `{ bidNumber, notificationId }` Binder payloads, diffing existing OS alarm IDs so repeat cold starts execute **0 redundant AlarmManager writes**.
  - Routes notification taps (both warm and cold launches) straight into `BidInspectorScreen` by resolving `bidNumber`.

---

## 4. Startup Performance & Reliability Design

Cold-start performance is engineered to paint Frame 1 immediately and keep the main thread free of jank:

1. **Splash Reveal with Hard-Dismiss Guard**: Branded splash fades after `450 ms` with a guaranteed `1,200 ms` hard-dismiss fallback so the overlay can never stall.
2. **Batched Theme Hydration (`ThemeContext`)**: Language (`EN`/`हिन्दी`), color mode (`Light`/`Dark`), and font scale (`S`/`M`/`L`, default `medium`) load in a single `Promise.all` and skip no-op `setState` calls when values match defaults.
3. **Staggered Post-Interaction Startup Pipeline**:
   - **T = 0 ms**: Paint cached UI & hydrate local `TenderRadarService` Watchlist/Radar from `AsyncStorage`.
   - **After Interactions (`InteractionManager.runAfterInteractions`)**: Run `App.tsx` primary `loadData()` (`isNetworkOnline` + `GeMLiveSyncService.syncFromPortal`) to warm the shared GeM CSRF session once.
   - **+900 ms after interactions**: `HomeScreen` runs `TenderRadarService.refreshRadar(false)` sequentially followed by `checkWatchedCorrigenda()`, reusing the warm session without OkHttp contention.
   - **+2,000 ms after interactions**: `NativeDailyNotifications.initialize()` verifies OS permission, ensures the Android channel & background fetch registration, and diffs scheduled alarms with zero redundant IPC when unchanged.
4. **Zero Background Animation Loops**: `AnimatedProfileIcon` triggers a crisp one-shot spring animation on tap rather than infinite `Animated.loop` ticks that starve the JS/UI bridge.
5. **Measured Result (`Pixel_8` Android Emulator)**: Cold launch completes in **~600 ms** with **0 skipped main-thread frames** and **0 JS errors**.
