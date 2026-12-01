import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchWithHardTimeout,
  getEndpointHealthSnapshot,
  resetEndpointHealthForTests,
} from '../utils/httpTimeout.ts';
import { GeMLiveSyncService } from '../services/GeMLiveSyncService.ts';
import { VaultSecurityService } from '../services/VaultSecurityService.ts';
import type { DeconstructedBidDoc } from '../types/index.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    async getItem(key: string) {
      return store.get(key) ?? null;
    },
    async setItem(key: string, val: string) {
      store.set(key, val);
    },
    store,
  };
}

describe('Production Resilience - Hard HTTP Timeouts, Cached Live Bids & Vault Lock', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetEndpointHealthForTests();
    VaultSecurityService.resetForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    VaultSecurityService.setStorageAdapterForTests(null);
    GeMLiveSyncService.setCacheStorageAdapterForTests(null);
  });

  it('aborts and records TIMEOUT when response.text() stalls after headers resolve', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => new Promise<string>(() => undefined), // Never resolves (simulated OkHttp stall)
    })) as unknown as typeof fetch;

    await assert.rejects(
      () => fetchWithHardTimeout('https://mkp.gem.gov.in/test-stall', { method: 'GET' }, 40),
      /timed out/i
    );

    const snap = getEndpointHealthSnapshot();
    assert.equal(snap.length, 1);
    assert.equal(snap[0].host, 'mkp.gem.gov.in');
    assert.equal(snap[0].lastStatus, 'TIMEOUT');
    assert.equal(snap[0].ok, false);
  });

  it('records healthy HTTP status and latency in zero-PII endpoint snapshot', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => '{"ok":true}',
    })) as unknown as typeof fetch;

    const res = await fetchWithHardTimeout('https://bidplus.gem.gov.in/all-bids-data', { method: 'POST' }, 500);
    assert.equal(res.ok, true);
    assert.equal(res.text, '{"ok":true}');

    const snap = getEndpointHealthSnapshot();
    assert.equal(snap.length, 1);
    assert.equal(snap[0].host, 'bidplus.gem.gov.in');
    assert.equal(snap[0].lastStatus, 200);
    assert.equal(snap[0].ok, true);
  });

  it('hydrates only still-open cached live bids and filters out expired entries', async () => {
    const mem = createMemoryStorage();
    const futureClose = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const pastClose = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

    const makeBid = (bidNumber: string, closingTimeUtc: string): DeconstructedBidDoc => ({
      bidNumber,
      b_id: bidNumber.replace(/\D/g, ''),
      title: `Tender ${bidNumber}`,
      department: 'Ministry of Railways',
      ministry: 'Ministry of Railways',
      type: 'PRODUCT',
      startTimeUtc: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
      closingTimeUtc,
      docUrl: 'https://bidplus.gem.gov.in/showbidDocument/100',
      boqItems: [],
      consignees: [],
      requiredDocuments: [],
    });

    await mem.setItem(
      '@gem-mobile-companion/live-bids-cache-v1',
      JSON.stringify({
        savedAtUtc: new Date().toISOString(),
        totalPortalBids: 42000,
        bids: [
          makeBid('GEM/2026/B/9900001', futureClose),
          makeBid('GEM/2026/B/9900002', pastClose),
        ],
      })
    );

    // Ensure in-memory catalog is empty before hydration test
    GeMLiveSyncService.clearLiveCatalogForTests?.();
    GeMLiveSyncService.setCacheStorageAdapterForTests(mem);

    const hydrated = await GeMLiveSyncService.hydrateCachedBids();
    assert.equal(hydrated.bids.length, 1);
    assert.equal(hydrated.bids[0].bidNumber, 'GEM/2026/B/9900001');
    assert.equal(hydrated.totalPortalBids, 42000);
  });

  it('persists opt-in biometric vault lock preference cleanly (defaults to false)', async () => {
    const mem = createMemoryStorage();
    VaultSecurityService.setStorageAdapterForTests(mem);

    assert.equal(await VaultSecurityService.isLockEnabled(), false);
    await VaultSecurityService.setLockEnabled(true);
    VaultSecurityService.resetForTests();
    assert.equal(await VaultSecurityService.isLockEnabled(), true);

    await VaultSecurityService.setLockEnabled(false);
    VaultSecurityService.resetForTests();
    assert.equal(await VaultSecurityService.isLockEnabled(), false);
  });
});
