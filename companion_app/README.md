# Government Tenders & Services (`companion_app`)

React Native (`0.74`) + Expo (`51`) + TypeScript mobile client for Android and iOS (`com.govttenders.services`).

See the root [README.md](../README.md) for the full project overview and live GeM feed status.

## Architecture Principles

- **Direct `Phone ↔ GeM`:** Talks directly to public `*.gem.gov.in` endpoints with zero custom backend server required.
- **Honest Data Only:** Never displays mock or hardcoded tenders; never fabricates commercial fields missing from official feeds or PDFs.
- **Zero Credentials Stored:** Never asks for or stores GeM logins, OTPs, or session cookies. Authenticated actions always open verified `*.gem.gov.in` URLs in the device browser.
- **On-Device Privacy:** Company vault documents, business profiles, bookmarks, and PDF scans stay strictly on the user's device.

## Folder Structure

```text
companion_app/
├── App.tsx          # Root 5-tab navigation shell & modal routing
├── app.json         # Expo config, app icons, Android/iOS identifiers
├── screens/         # Home, Marketplace, Bids, Auctions, Inspector, Vault, Profile
├── components/      # Reusable cards, PDF/ATC/Shield panels, error boundary
├── services/        # GeM live clients, PDF extractor, Radar, Vault, Document opener
├── theme/           # Design tokens, Light/Dark theme, EN/Hindi localization
├── utils/           # Hard HTTP timeouts, network probes, INR/date formatters
└── tests/           # 38 unit test suites (193 tests via node:test)
```

## Commands

```bash
npm install --legacy-peer-deps

npm run typecheck   # Strict TypeScript check
npm test            # Run all 193 unit tests
npm start           # Start Metro dev server
```

### Verify Production Bundles

```bash
npx expo export:embed --entry-file index.js --platform android --dev false --bundle-output /tmp/gem-a.bundle --assets-dest /tmp/gem-a-assets
npx expo export:embed --entry-file index.js --platform ios --dev false --bundle-output /tmp/gem-i.bundle --assets-dest /tmp/gem-i-assets
```

## More Docs

- [System Design](../SYSTEM_DESIGN.md)
- [API Reference](../API.md)
- [Deployment & Release Guide](../DEPLOYMENT.md)
- [Privacy Policy](../PRIVACY_POLICY.md)
