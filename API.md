# API & GeM Endpoint Specification

This document specifies:
1. **Part A (Production Mobile Runtime):** All official public `*.gem.gov.in` endpoints and verified portal handoff URLs called directly by `companion_app/`.
2. **Part B (Optional Backend Server):** The Flask REST API blueprint (`backend/app/api/gem_portal.py`) available if an organization chooses to deploy the optional ingestion/analytics server.

> **Related Docs:** [README.md](README.md) · [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) · [BACKEND.md](BACKEND.md) · [DEPLOYMENT.md](DEPLOYMENT.md)

---

## Part A: Direct `Phone ↔ GeM` Production Endpoints (`companion_app`)

The production mobile app calls official public GeM endpoints directly over HTTPS with zero custom middleware.

### 1. Public Tenders, Reverse Auctions & Corrigenda (`bidplus.gem.gov.in`)

| Method | Endpoint | Consuming Service | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `https://bidplus.gem.gov.in/all-bids` | `GeMLiveSyncService` | Acquires fresh `csrf_bd_gem_nk` token and `Set-Cookie` session headers (cached 10 min). |
| `POST` | `https://bidplus.gem.gov.in/all-bids-data` | `GeMLiveSyncService`, `TenderRadarService`, `SimilarBidsService` | Queries GeM's public Solr tender catalog with pagination, keyword search, type/status filters, and sorting. |
| `POST` | `https://bidplus-global.gem.gov.in/all-bids-data` | `GeMLiveSyncService` | Fallback public feed endpoint if the primary national handshake fails. |
| `POST` | `https://bidplus.gem.gov.in/public-bid-other-details` | `GeMLiveSyncService`, `TenderRadarService` | Probes live `hasCorrigendum` and `hasRepresentation` flags for a bid ID. |
| `POST` | `https://bidplus.gem.gov.in/bidding/bid/viewCorrigendum/{bidId}` | `CorrigendumViewerService` | Fetches published corrigendum/amendment list for a bid. |
| `POST` | `https://bidplus.gem.gov.in/bidding/bid/getPublicTchtml/{amendmentId}` | `CorrigendumViewerService` | Fetches rendered HTML content of an individual corrigendum / ATC update. |
| `GET` | `https://bidplus.gem.gov.in/publish-representations/{bidId}` | `CorrigendumViewerService` | Fetches published buyer Q&A / vendor representations. |
| `GET` | `https://bidplus.gem.gov.in/showbidDocument/{bidId}` | `BidDocumentViewer`, `LocalPdfScanner`, `PortalDocService` | Downloads official Bid PDF directly for native viewing and on-device extraction (also supports RA/custom/BOQ official document URLs when returned by Solr). |

#### Request Contract: `POST https://bidplus.gem.gov.in/all-bids-data`
- **Content-Type:** `application/x-www-form-urlencoded; charset=UTF-8`
- **Headers:** `Accept: application/json`, `X-Requested-With: XMLHttpRequest`, `Cookie: <sessionCookie>`, `Referer: https://bidplus.gem.gov.in/all-bids`
- **Form Fields:** `payload=<JSON>&csrf_bd_gem_nk=<csrfToken>`

```json
{
  "page": 1,
  "param": {
    "searchBid": "Solar",
    "searchType": "fullText"
  },
  "filter": {
    "bidStatusType": "ongoing_bids",
    "byType": "all",
    "highBidValue": "",
    "byEndDate": { "from": "", "to": "" },
    "sort": "Bid-Start-Date-Latest"
  }
}
```

- **Supported Filter Values:**
  - `bidStatusType`: `"ongoing_bids"` | `"bidrastatus"` (Closed/Evaluated) | `"cancelled_bids"`
  - `byType`: `"all"` | `"product"` | `"service"` | `"bidToRA"` | `"boq"` | `"custom"`
  - `highBidValue`: `""` | `"highValue"`
  - `sort`: `"Bid-Start-Date-Latest"` | `"Bid-Start-Date-Oldest"` | `"Bid-End-Date-Oldest"` | `"Bid-End-Date-Latest"`
- **Session Recovery:** On HTTP `403` or non-JSON HTML response, `GeMLiveSyncService` refreshes the CSRF session once and retries the POST automatically.

---

### 2. Marketplace Products & Official GeM Services (`mkp.gem.gov.in`)

| Method | Endpoint | Consuming Service | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `https://mkp.gem.gov.in/search?q={query}&page={page}` | `GeMClientCrawler` | Live product catalog search & category slug discovery. |
| `GET` | `https://mkp.gem.gov.in/{categorySlug}/search?don_load_facets=true&home=false&page={page}&select_custom_filter=false&_xhr=1` | `GeMClientCrawler` | Live XHR category product listings (pricing, brand/model, image, catalog link). |
| `GET` | `https://mkp.gem.gov.in/cms/others/api/services?page={page}&per_page=20&filter_active=true` | `GeMServicesClient` | Paginated directory of 380+ active official GeM Services. |
| `GET` | `https://mkp.gem.gov.in/cms/others/api/services/{serviceId}` | `GeMServicesClient` | Official service specification, SLA/STC text, version, core parameters, RA/QCBS/splitting flags, and total catalog count. |
| `GET` | `https://mkp.gem.gov.in/pub/api/service_catalogs/{serviceId}/get_seller_list?page={page}&per_page={n}` | `GeMServicesClient` | Paginated list of registered service providers (cached locally on disk in `gem-service-providers-v1/`). |
| `GET` | `https://mkp.gem.gov.in/pub/api/service_catalogs/{serviceId}/get_seller_details?seller_id={sellerId}&show_seller_details=true` | `GeMServicesClient` | Verified project count, total contract value, and seller certificates for a specific registered provider. |

---

### 3. Verified Official GeM Portal Handoff URLs

All authenticated operations open directly on official GeM domains (never proxied or credential-scraped):

| Workflow | Official Destination URL |
| :--- | :--- |
| Official Portal Home / Login / Dashboard | `https://gem.gov.in` / `https://sso.gem.gov.in` |
| Live Bid & RA Participation | `https://bidplus.gem.gov.in/all-bids` |
| Buyer KYC Registration | `https://mkp.gem.gov.in/registration/signup#!/buyer` |
| Seller KYC Registration | `https://mkp.gem.gov.in/registration/signup#!/seller` |
| Awarded Contracts Directory | `https://gem.gov.in/view_contracts` |

---

## Part B: Optional Flask Backend REST API (`backend/`)

> **Note:** The standalone mobile app (`companion_app`) does **not** call or depend on this server in production. These routes exist in [`backend/app/api/gem_portal.py`](backend/app/api/gem_portal.py) (mounted at `/api/portal`) for optional server-side ingestion or web analytics deployments.

| Method | Path | Query Params / Body | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | — | Service liveness check (`{"status":"ok","service":"MiroFish Backend"}`). |
| `POST` | `/api/portal/sync-daily-bids` | `pages` (int, default `5`) | Crawls live bids from `bidplus.gem.gov.in` and upserts to Supabase / local JSON cache. |
| `GET` | `/api/portal/live-bids` | `pages` (int, default `5`) | Returns freshly crawled public tenders without database caching. |
| `GET` | `/api/portal/market-pulse` | — | Returns aggregate market metrics for active tenders. |
| `GET` | `/api/portal/feed` | `userId`, `bidType`, `domainCategory`, `category`, `state`, `minScore` | Returns filtered/ranked tender feed from `GemPortalService`. |
| `GET` | `/api/portal/search` | `q` (string) | Full-text keyword search across tender title, department, or bid number. |
| `GET` | `/api/portal/alerts` | — | Returns active tender alerts (corrigenda, closing soon). |
| `GET` | `/api/portal/bid/<bid_number>/fundamentals` | Path: `bid_number` | Returns structured 2×2 tender fundamentals (`404` if not found). |
| `GET` | `/api/portal/auctions` | `type` (`reverse` \| `forward`) | Returns active reverse or forward auction listings. |
| `GET` | `/api/portal/portfolio` | `userId` | Lists tracked portfolio bids for a user. |
| `POST` | `/api/portal/portfolio` | JSON payload | Adds a bid entry to portfolio tracking (`201 Created`). |
| `GET` | `/api/portal/products` | `category`, `q` | Returns catalog products filtered by category or search query. |
| `GET` | `/api/portal/contracts` | — | Returns concluded/executed contract summaries. |

### Standard JSON Response Envelope (Optional Backend)
```json
{
  "success": true,
  "count": 20,
  "data": [ ... ]
}
```
Errors return `{"success": false, "error": "<reason>"}` with standard HTTP status codes (`400`, `404`, `500`).
