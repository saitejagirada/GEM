# Data Layer, On-Device Persistence & Optional Backend

This document explains how data is persisted, cached, and synchronized in production — covering both the **zero-backend on-device data layer** used by `companion_app` and the **optional Python Flask + PostgreSQL/Supabase backend** in `backend/`.

> **Related Docs:** [README.md](README.md) · [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) · [API.md](API.md) · [DEPLOYMENT.md](DEPLOYMENT.md)

---

## 1. Production Mobile Architecture: Zero Required Backend

In production, `companion_app/` runs **100% standalone** with no custom backend server to host, scale, or pay for:

- **Zero backend uptime dependency:** Live tenders, products, services, provider directories, corrigenda, and PDFs stream directly from `bidplus.gem.gov.in` and `mkp.gem.gov.in`.
- **Zero vendor data on third-party servers:** Every business profile, compliance document, saved bookmark, and tender scan stays inside the user's Android/iOS app sandbox.
- **OS-native background execution:** Periodic background checks run via Android `WorkManager`/`AlarmManager` and iOS `BGAppRefreshTask`/`UNUserNotificationCenter` (`NativeDailyNotifications.ts`), requiring zero push-notification backend server.

---

## 2. On-Device Persistence Schema (`companion_app`)

### 2.1 `AsyncStorage` Key Registry

| Storage Key | Owning Service | Data Stored & Bounds |
| :--- | :--- | :--- |
| `@gem-mobile-companion/tender-radar-v1` | `TenderRadarService` | Up to 6 keywords, filters, cached keyword results (5 min TTL), up to 40 watched bookmarks (`schemaVersion: 2` with `lastReviewedAtUtc` & `lastKnownStatus`), up to 400 seen bid IDs. |
| `@gem-mobile-companion/daily-tracker-notifs-v1` | `DailyTrackerNotificationService` | Master alert toggle (`enabled`), `readIds`, `dismissedIds`, `deliveredOsIds` (each capped at 120 entries). |
| `@gem-mobile-companion/business-profile-v1` | `BusinessProfileService` | Vendor's private eligibility profile (company name, turnover, experience years, MSE/Udyam, Startup, MII class, OEM status, GST/PAN metadata). |
| `@gem-mobile-companion/company-doc-locker-v1` | `CompanyDocLockerService` | Metadata + locally extracted facts + expiry dates for the 7 reusable company document slots (`GST`, `PAN`, `UDYAM`, `TURNOVER`, `EXPERIENCE`, `ISO_QUALITY`, `BANK_MANDATE`). |
| `@gem-mobile-companion/local-pdf-scan-v7` | `LocalPdfScanner` | Bounded **25-entry LRU cache** of compact extracted tender fundamentals & searchable snippets (never stores raw PDF binaries). |
| `@gem-mobile-companion/workspace-documents-v1` | `WorkspaceStorage` | Bid-linked local preparation attachments and persistence status (`PERSISTED` vs `SESSION_ONLY`). |
| `@gem-mobile-companion/workspace-portfolio-v1` | `WorkspaceStorage` | Local tracking records for tenders being prepared by the vendor. |
| `@gem-mobile-companion/official-handoffs-v1` | `WorkspaceStorage` | Timestamped audit log of official `*.gem.gov.in` handoff opens per bid number. |
| `@gem-mobile-companion/bid-checklist-ticks-v1` | `WorkspaceStorage` | Manual checklist completion ticks per bid number. |
| `@gem-mobile-companion/service-sellers-v1:{id}` | `GeMServicesClient` | Fallback cache for registered service providers when filesystem storage is unavailable. |
| `@gem-mobile-companion/live-bids-cache-v1` | `GeMLiveSyncService` | Last 30 live ongoing bids + portal total count for instant weak-network startup (reconciled against closing UTC timestamps). |
| `@gem-mobile-companion/vault-biometric-lock-v1` | `VaultSecurityService` | Opt-in biometric lock toggle (`true`/`false`, default `false`) protecting the on-device Company Vault. |
| `@gem-mobile-companion/ui-color-mode-v1` | `ThemeContext` | Persisted `light` / `dark` preference. |
| `@gem-mobile-companion/ui-font-scale-v2` | `ThemeContext` | Persisted `small` (`0.9×`), `medium` (`1.0×`, default), or `large` (`1.15×`) text scale. |
| `@gem-mobile-companion/ui-language-v1` | `LanguageAndGlossaryService` | Persisted UI language (`en` or `hi` हिन्दी). |

### 2.2 Private Device File System Directories (`expo-file-system`)

| Directory | Base Path | Owning Service | Purpose & Lifecycle |
| :--- | :--- | :--- | :--- |
| `gem-company-locker/` | `documentDirectory` | `CompanyDocLockerService` | Persistent private copies of reusable company compliance PDFs/images; deleted immediately when removed or cleared by user. |
| `gem-workspace/` | `documentDirectory` | `WorkspaceStorage` | Persistent bid-specific preparation attachments organized per bid; user-managed removal & clear-all. |
| `gem-service-providers-v1/` | `cacheDirectory` / `documentDirectory` | `GeMServicesClient` | Persistent JSON disk cache (`{serviceId}.json`) of fetched service provider directories for instant offline/cache-first search (refetched only on cache miss or explicit refresh). |
| Temporary scan PDFs | `cacheDirectory` | `LocalPdfScanner` | Temporary ≤12 MB bid PDF downloaded for local text extraction and **deleted immediately** after extraction completes. |

### 2.3 OS Background & Alarm State
- **Background Fetch Task ID:** `gem-daily-radar-background-fetch` (minimum interval 30 minutes, `stopOnTerminate: false`, `startOnBoot: true`).
- **Android Notification Channel:** `gem-daily-tracker` (`IMPORTANCE_HIGH`, vibration `[0, 220, 140, 220]`, `#0B4F71` accent, lock-screen `PUBLIC`).
- **Scheduled Local Alarms:** Up to 6 soonest closing-soon deadlines (`gem-closing-{bidNumber}-24h|3h`) + daily 9:00 AM Radar check (`gem-daily-radar-morning-brief`), synced via identifier diffing to avoid unnecessary AlarmManager rewrites.

---

## 3. Optional Server-Side Backend (`backend/`)

The repository also retains an optional Python Flask backend (`backend/`) and PostgreSQL/Supabase schema (`backend/database/supabase_schema.sql`). **You do not need to deploy `backend/` to ship the mobile app to production.** Deploy it only if you plan to add multi-user enterprise dashboards, server-side scheduled crawling, or centralized analytics in a future phase.

### 3.1 Optional Backend Components
- **Application Factory** ([`backend/app/__init__.py`](backend/app/__init__.py)): Flask app with CORS on `/api/*`, request logging, `/health`, and blueprints (`/api/portal`, `/api/graph`, `/api/simulation`, `/api/report`).
- **Portal Ingestion Services**:
  - [`backend/app/services/gem_daily_ingestion.py`](backend/app/services/gem_daily_ingestion.py): Automated public tender crawler writing to Supabase PostgreSQL and offline fallback JSON (`backend/data/live_gem_bids.json`).
  - [`backend/app/services/gem_product_ingestion.py`](backend/app/services/gem_product_ingestion.py): Catalog product ingestion utility.
  - [`backend/app/services/gem_portal_service.py`](backend/app/services/gem_portal_service.py): Feed filtering, search, and fundamentals query service.

### 3.2 Optional PostgreSQL / Supabase Schema (`backend/database/supabase_schema.sql`)

| Table | Primary Key | Purpose |
| :--- | :--- | :--- |
| `public.tenders` | `bid_number` | Master tender catalog with generated stored `tsvector` (`search_vector`) for fast full-text search. |
| `public.tender_fundamentals` | `id` (UUID, FK → `tenders`) | Turnover, experience, delivery days, ePBG %, OEM requirement, technical clauses (`JSONB`), and required docs. |
| `public.reverse_auctions` | `ra_number` | Reverse auction state, parent bid FK, current L1, min decrement, auto-extension, status. |
| `public.corrigenda` | `id` | Tender amendments, reconfirmation deadlines, and action-required flags. |
| `public.vendor_profiles` | `user_id` | Optional server-side vendor profile storage (protected by Row-Level Security). |
| `public.vendor_portfolio` | `id` | Optional server-side tracked bids per tenant (protected by Row-Level Security). |

### Running Optional Backend Locally (If Needed)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest tests/
python run.py
```
