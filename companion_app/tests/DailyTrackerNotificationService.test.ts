import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DailyTrackerNotificationService,
  buildDailyTrackerNotifications,
  buildScheduledClosingAlerts,
  formatNotificationTimeAgo,
} from '../services/DailyTrackerNotificationService.ts';
import type { TenderRadarState } from '../services/TenderRadarService.ts';
import type { DeconstructedBidDoc } from '../types/index.ts';

const makeBid = (bidNumber: string, title: string, hoursAhead: number): DeconstructedBidDoc => ({
  bidNumber,
  b_id: bidNumber.replace(/\D/g, ''),
  title,
  department: 'Department of Defence',
  ministry: 'Ministry of Defence',
  type: 'PRODUCT',
  startTimeUtc: new Date(Date.now() - 3600 * 1000).toISOString(),
  closingTimeUtc: new Date(Date.now() + hoursAhead * 3600 * 1000).toISOString(),
  docUrl: `https://bidplus.gem.gov.in/showbidDocument/${bidNumber.replace(/\D/g, '')}`,
  boqItems: [{ itemTitle: title, quantity: 50, unit: 'Units', specsSummary: '' }],
  consignees: [],
  requiredDocuments: [],
});

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    async getItem(k: string) {
      return map.get(k) ?? null;
    },
    async setItem(k: string, v: string) {
      map.set(k, v);
    },
  };
}

describe('DailyTrackerNotificationService - ChatGPT-style Daily Radar Alerts', () => {
  beforeEach(() => {
    DailyTrackerNotificationService.resetForTests();
    DailyTrackerNotificationService.setStorageAdapterForTests(createMemoryStorage());
  });

  it('builds prioritized Corrigendum, Closing Soon, New Match, and Daily Digest notifications from real Radar data', () => {
    const now = Date.now();
    const corrigBid = makeBid('GEM/2026/B/9200001', 'Solar Microgrid 25kW', 72);
    const urgentBid = makeBid('GEM/2026/B/9200002', 'IP CCTV Surveillance Kit', 5);
    const freshBid = makeBid('GEM/2026/B/9200003', 'Solar LED Street Light', 96);

    const radarState: TenderRadarState = {
      hydrated: true,
      config: { keywords: ['Solar', 'CCTV'], vehicleFilter: 'all', highValueOnly: false },
      watched: [
        {
          bid: corrigBid,
          savedAtUtc: new Date(now - 7200 * 1000).toISOString(),
          hasCorrigendum: true,
          corrigendumCheckedAt: new Date(now - 120 * 1000).toISOString(),
        },
        {
          bid: urgentBid,
          savedAtUtc: new Date(now - 3600 * 1000).toISOString(),
        },
      ],
      seenBidNumbers: ['GEM/2026/B/9200001', 'GEM/2026/B/9200002'],
      byKeyword: {
        Solar: { keyword: 'Solar', total: 2, bids: [freshBid] },
        CCTV: { keyword: 'CCTV', total: 1, bids: [urgentBid] },
      },
      lastRefreshedAt: now - 60 * 1000,
      isRefreshing: false,
      refreshedKeywordsCount: 2,
    };

    const list = buildDailyTrackerNotifications(
      radarState,
      DailyTrackerNotificationService.getPrefs(),
      now
    );

    assert.equal(list.length, 4);
    assert.equal(list[0].kind, 'CORRIGENDUM');
    assert.equal(list[0].timeAgoLabel, '2m ago');
    assert.equal(list[1].kind, 'CLOSING_SOON');
    assert.ok(list[1].title.includes('Closing in'));
    assert.equal(list[2].kind, 'NEW_MATCH');
    assert.ok(list[2].body.includes('GEM/2026/B/9200003'));
    assert.equal(list[3].kind, 'DAILY_DIGEST');
  });

  it('persists enabled toggle, read state, and dismiss filtering cleanly', async () => {
    const now = Date.now();
    assert.equal(formatNotificationTimeAgo(now - 10_000, now), 'Just now');
    assert.equal(formatNotificationTimeAgo(now - 3 * 60_000, now), '3m ago');

    await DailyTrackerNotificationService.setEnabled(false);
    assert.equal(DailyTrackerNotificationService.getPrefs().enabled, false);

    await DailyTrackerNotificationService.dismiss('notif-1');
    assert.ok(DailyTrackerNotificationService.getPrefs().dismissedIds.includes('notif-1'));
    assert.ok(DailyTrackerNotificationService.getPrefs().readIds.includes('notif-1'));

    await DailyTrackerNotificationService.markDeliveredToOs(['os-1', 'os-2']);
    assert.deepEqual(DailyTrackerNotificationService.getPrefs().deliveredOsIds, ['os-1', 'os-2']);
  });

  it('schedules 24h and 3h OS closing alarms only for future deadlines', () => {
    const now = Date.now();
    const soonBid = makeBid('GEM/2026/B/9300001', 'UPS 5kVA Online', 30); // Both 24h & 3h alarms in future
    const verySoonBid = makeBid('GEM/2026/B/9300002', 'CCTV Dome', 10);   // Only 3h alarm in future
    const expiredBid = makeBid('GEM/2026/B/9300003', 'Old Tender', -2);   // No alarms

    const radarState: TenderRadarState = {
      hydrated: true,
      config: { keywords: ['UPS'], vehicleFilter: 'all', highValueOnly: false },
      watched: [
        { bid: soonBid, savedAtUtc: new Date(now).toISOString() },
        { bid: verySoonBid, savedAtUtc: new Date(now).toISOString() },
        { bid: expiredBid, savedAtUtc: new Date(now).toISOString() },
      ],
      seenBidNumbers: [],
      byKeyword: {},
      lastRefreshedAt: now,
      isRefreshing: false,
      refreshedKeywordsCount: 1,
    };

    const alarms = buildScheduledClosingAlerts(radarState, now);
    assert.equal(alarms.length, 3);
    assert.equal(alarms[0].identifier, 'gem-closing-GEM/2026/B/9300001-24h');
    assert.equal(alarms[1].identifier, 'gem-closing-GEM/2026/B/9300002-3h');
    assert.equal(alarms[2].identifier, 'gem-closing-GEM/2026/B/9300001-3h');
    assert.ok(alarms.every((a) => a.triggerAtMs > now));
  });
});
