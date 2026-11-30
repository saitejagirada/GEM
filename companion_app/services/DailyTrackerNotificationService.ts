/**
 * GeM Daily Tracker Notification Engine (100% On-Device, Direct Phone <-> GeM)
 *
 * Synthesizes clean, conversational ChatGPT-style notification cards strictly
 * from real live TenderRadarService matches, closing-soon deadlines, and GeM
 * corrigenda — zero backend server, zero fabricated tenders.
 */

import type { DeconstructedBidDoc } from '../types/index.ts';
import type { TenderRadarState } from './TenderRadarService.ts';
import { TenderRadarService } from './TenderRadarService.ts';

export type DailyNotificationKind =
  | 'NEW_MATCH'
  | 'CLOSING_SOON'
  | 'CORRIGENDUM'
  | 'DAILY_DIGEST';

export interface DailyTrackerNotification {
  id: string;
  kind: DailyNotificationKind;
  appLabel: string;
  title: string;
  body: string;
  timestampMs: number;
  timeAgoLabel: string;
  priority: number; // Higher surfaces first
  bid?: DeconstructedBidDoc;
  keyword?: string;
  matchCount?: number;
  isRead: boolean;
}

export interface DailyNotificationPrefs {
  enabled: boolean;
  readIds: string[];
  dismissedIds: string[];
  deliveredOsIds: string[];
  lastBannerShownId: string | null;
}

export interface ScheduledClosingAlertPlan {
  identifier: string;
  bidNumber: string;
  triggerAtMs: number;
  title: string;
  body: string;
  bid: DeconstructedBidDoc;
}

interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

type PrefsListener = (prefs: DailyNotificationPrefs) => void;
type PreviewListener = (notification: DailyTrackerNotification) => void;

const STORAGE_KEY = '@gem-mobile-companion/daily-tracker-notifs-v1';
const MAX_TRACKED_IDS = 120;

export function formatNotificationTimeAgo(timestampMs: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Yesterday' : `${days}d ago`;
}

function formatRemainingCompact(closingTimeUtc: string, nowMs: number): { label: string; ms: number } | null {
  if (!closingTimeUtc) return null;
  const ts = new Date(closingTimeUtc).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffMs = ts - nowMs;
  if (diffMs <= 0) return null;
  const totalMins = Math.max(1, Math.floor(diffMs / 60000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return { label: `${days}d ${hours}h`, ms: diffMs };
  if (hours > 0) return { label: `${hours}h ${mins}m`, ms: diffMs };
  return { label: `${mins}m`, ms: diffMs };
}

function cleanSnippet(text: string | undefined, maxLen = 84): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Deterministically builds prioritized ChatGPT-style conversational notifications
 * from live Daily Radar & Watchlist state.
 */
export function buildDailyTrackerNotifications(
  radar: TenderRadarState,
  prefs: DailyNotificationPrefs,
  nowMs: number = Date.now()
): DailyTrackerNotification[] {
  const dismissedSet = new Set(prefs.dismissedIds);
  const readSet = new Set(prefs.readIds);
  const items: DailyTrackerNotification[] = [];

  const allMatches = TenderRadarService.getAggregatedMatches(radar);
  const refreshedAt = radar.lastRefreshedAt > 0 ? radar.lastRefreshedAt : nowMs;

  // 1. Live Corrigendum Alerts on Watched Tenders (Highest urgency)
  for (const entry of radar.watched) {
    if (!entry.hasCorrigendum && !entry.hasRepresentation) continue;
    const id = `corrig:${entry.bid.bidNumber}:${entry.hasCorrigendum ? 'c' : 'r'}`;
    if (dismissedSet.has(id)) continue;
    const checkedTs = entry.corrigendumCheckedAt ? Date.parse(entry.corrigendumCheckedAt) : nowMs;
    const ts = Number.isFinite(checkedTs) ? checkedTs : nowMs;
    const kindLabel = entry.hasCorrigendum ? 'Corrigendum Published' : 'Buyer Representation Update';
    items.push({
      id,
      kind: 'CORRIGENDUM',
      appLabel: 'GeM Daily Tracker',
      title: `${kindLabel} · ${entry.bid.bidNumber}`,
      body: `GeM updated "${cleanSnippet(entry.bid.title, 76)}" (${cleanSnippet(entry.bid.department, 48)}). Inspect the updated tender PDF before quoting so no revised ATC clause is missed.`,
      timestampMs: ts,
      timeAgoLabel: formatNotificationTimeAgo(ts, nowMs),
      priority: 100,
      bid: entry.bid,
      isRead: readSet.has(id),
    });
  }

  // 2. Urgent Closing-Soon Alerts (< 24h left) across Watched + Daily Radar matches
  const seenClosing = new Set<string>();
  const closingCandidates: Array<{ bid: DeconstructedBidDoc; keyword?: string; remaining: { label: string; ms: number } }> = [];

  for (const entry of radar.watched) {
    const rem = formatRemainingCompact(entry.bid.closingTimeUtc, nowMs);
    if (rem && rem.ms <= 24 * 3600 * 1000) {
      seenClosing.add(entry.bid.bidNumber);
      closingCandidates.push({ bid: entry.bid, remaining: rem });
    }
  }
  for (const match of allMatches) {
    if (seenClosing.has(match.bid.bidNumber)) continue;
    const rem = formatRemainingCompact(match.bid.closingTimeUtc, nowMs);
    if (rem && rem.ms <= 24 * 3600 * 1000) {
      seenClosing.add(match.bid.bidNumber);
      closingCandidates.push({ bid: match.bid, keyword: match.matchedKeywords[0], remaining: rem });
    }
  }

  closingCandidates.sort((a, b) => a.remaining.ms - b.remaining.ms);
  for (const urgent of closingCandidates.slice(0, 2)) {
    const dayBucket = new Date(nowMs).toISOString().slice(0, 10);
    const id = `closing:${urgent.bid.bidNumber}:${dayBucket}`;
    if (dismissedSet.has(id)) continue;
    const qty = urgent.bid.boqItems?.[0]?.quantity;
    const qtyPart = qty ? ` for ${qty.toLocaleString('en-IN')} units` : '';
    items.push({
      id,
      kind: 'CLOSING_SOON',
      appLabel: 'GeM Daily Tracker',
      title: `Closing in ${urgent.remaining.label} · ${urgent.bid.bidNumber}`,
      body: `"${cleanSnippet(urgent.bid.title, 74)}" from ${cleanSnippet(urgent.bid.department, 46)}${qtyPart} closes soon. Tap to review eligibility, EMD terms, or prepare your documents.`,
      timestampMs: nowMs,
      timeAgoLabel: 'Closing soon',
      priority: 90,
      bid: urgent.bid,
      keyword: urgent.keyword,
      isRead: readSet.has(id),
    });
  }

  // 3. New Daily Radar Tender Arrivals (Unseen matches)
  const newMatches = allMatches.filter((m) => m.isNew);
  if (newMatches.length > 0) {
    const top = newMatches[0];
    const kws = Array.from(new Set(newMatches.flatMap((m) => m.matchedKeywords))).slice(0, 3);
    const id = `new:${top.bid.bidNumber}:${newMatches.length}`;
    if (!dismissedSet.has(id)) {
      const rem = formatRemainingCompact(top.bid.closingTimeUtc, nowMs);
      const closingNote = rem ? ` Closes in ${rem.label}.` : '';
      items.push({
        id,
        kind: 'NEW_MATCH',
        appLabel: 'GeM Daily Tracker',
        title:
          newMatches.length === 1
            ? `New ${kws[0] || 'GeM'} Tender Matched`
            : `${newMatches.length} New ${kws.join(' & ')} Tenders Found`,
        body: `Top match: "${cleanSnippet(top.bid.title, 76)}" (${top.bid.bidNumber}) from ${cleanSnippet(top.bid.department, 46)}.${closingNote}`,
        timestampMs: refreshedAt,
        timeAgoLabel: formatNotificationTimeAgo(refreshedAt, nowMs),
        priority: 85,
        bid: top.bid,
        keyword: kws[0],
        matchCount: newMatches.length,
        isRead: readSet.has(id),
      });
    }
  }

  // 4. Clean Conversational Daily Brief when Radar is active & has live matches
  if (radar.config.keywords.length > 0 && allMatches.length > 0) {
    const dayBucket = new Date(nowMs).toISOString().slice(0, 10);
    const id = `digest:${dayBucket}:${allMatches.length}`;
    if (!dismissedSet.has(id)) {
      const top = allMatches[0];
      const kwsLabel = radar.config.keywords.slice(0, 3).join(', ');
      const extraKw = radar.config.keywords.length > 3 ? ` +${radar.config.keywords.length - 3} more` : '';
      items.push({
        id,
        kind: 'DAILY_DIGEST',
        appLabel: 'GeM Daily Tracker',
        title: `Today's Radar Brief · ${allMatches.length} Live Matches`,
        body: `Tracking ${kwsLabel}${extraKw}. Latest live tender: "${cleanSnippet(top.bid.title, 72)}" (${top.bid.bidNumber}) by ${cleanSnippet(top.bid.department, 44)}.`,
        timestampMs: refreshedAt,
        timeAgoLabel: formatNotificationTimeAgo(refreshedAt, nowMs),
        priority: 60,
        bid: top.bid,
        keyword: top.matchedKeywords[0],
        matchCount: allMatches.length,
        isRead: readSet.has(id),
      });
    }
  }

  return items.sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.timestampMs - a.timestampMs;
  });
}

/**
 * Computes exact future OS alarm schedules (24h and 3h before closing) for
 * watched & tracked open tenders so Android/iOS Notification Center delivers
 * reminders even when the app is completely closed.
 */
export function buildScheduledClosingAlerts(
  radar: TenderRadarState,
  nowMs: number = Date.now()
): ScheduledClosingAlertPlan[] {
  const plans: ScheduledClosingAlertPlan[] = [];
  const seenBids = new Set<string>();
  const candidates: DeconstructedBidDoc[] = [];

  for (const entry of radar.watched) {
    if (entry?.bid?.bidNumber && !seenBids.has(entry.bid.bidNumber)) {
      seenBids.add(entry.bid.bidNumber);
      candidates.push(entry.bid);
    }
  }
  for (const match of TenderRadarService.getAggregatedMatches(radar)) {
    if (match?.bid?.bidNumber && !seenBids.has(match.bid.bidNumber)) {
      seenBids.add(match.bid.bidNumber);
      candidates.push(match.bid);
    }
    if (candidates.length >= 12) break;
  }

  const offsets: Array<{ hoursBefore: number; tag: string }> = [
    { hoursBefore: 24, tag: '24h' },
    { hoursBefore: 3, tag: '3h' },
  ];

  for (const bid of candidates) {
    const closeMs = bid.closingTimeUtc ? new Date(bid.closingTimeUtc).getTime() : NaN;
    if (!Number.isFinite(closeMs) || closeMs <= nowMs + 5 * 60_000) continue;

    for (const off of offsets) {
      const triggerAtMs = closeMs - off.hoursBefore * 3600 * 1000;
      if (triggerAtMs <= nowMs + 60_000) continue;
      plans.push({
        identifier: `gem-closing-${bid.bidNumber}-${off.tag}`,
        bidNumber: bid.bidNumber,
        triggerAtMs,
        title: `Closing in ${off.hoursBefore}h · ${bid.bidNumber}`,
        body: `"${cleanSnippet(bid.title, 76)}" (${cleanSnippet(bid.department, 46)}) closes in ${off.hoursBefore} hours. Tap to review terms or prepare documents.`,
        bid,
      });
    }
  }

  return plans.sort((a, b) => a.triggerAtMs - b.triggerAtMs).slice(0, 16);
}

export class DailyTrackerNotificationService {
  private static prefs: DailyNotificationPrefs = {
    enabled: true,
    readIds: [],
    dismissedIds: [],
    deliveredOsIds: [],
    lastBannerShownId: null,
  };
  private static hydrated = false;
  private static storageOverride: KeyValueStorage | null = null;
  private static listeners = new Set<PrefsListener>();
  private static previewListeners = new Set<PreviewListener>();

  public static setStorageAdapterForTests(adapter: KeyValueStorage | null): void {
    this.storageOverride = adapter;
  }

  public static resetForTests(): void {
    this.prefs = {
      enabled: true,
      readIds: [],
      dismissedIds: [],
      deliveredOsIds: [],
      lastBannerShownId: null,
    };
    this.hydrated = false;
    this.listeners.clear();
    this.previewListeners.clear();
  }

  public static getPrefs(): DailyNotificationPrefs {
    return this.prefs;
  }

  public static subscribe(listener: PrefsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public static subscribePreview(listener: PreviewListener): () => void {
    this.previewListeners.add(listener);
    return () => {
      this.previewListeners.delete(listener);
    };
  }

  public static triggerBannerPreview(notification: DailyTrackerNotification): void {
    for (const listener of this.previewListeners) {
      try {
        listener(notification);
      } catch {
        // Ignore listener error
      }
    }
  }

  private static emit(): void {
    const snap: DailyNotificationPrefs = {
      ...this.prefs,
      readIds: [...this.prefs.readIds],
      dismissedIds: [...this.prefs.dismissedIds],
      deliveredOsIds: [...this.prefs.deliveredOsIds],
    };
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // Keep notifying remaining listeners
      }
    }
  }

  public static async hydrate(): Promise<DailyNotificationPrefs> {
    if (this.hydrated) return this.prefs;
    const storage = await this.getStorage();
    if (storage) {
      try {
        const raw = await storage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<DailyNotificationPrefs>;
          this.prefs = {
            enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
            readIds: Array.isArray(parsed.readIds)
              ? parsed.readIds.filter((x) => typeof x === 'string').slice(0, MAX_TRACKED_IDS)
              : [],
            dismissedIds: Array.isArray(parsed.dismissedIds)
              ? parsed.dismissedIds.filter((x) => typeof x === 'string').slice(0, MAX_TRACKED_IDS)
              : [],
            deliveredOsIds: Array.isArray(parsed.deliveredOsIds)
              ? parsed.deliveredOsIds.filter((x) => typeof x === 'string').slice(0, MAX_TRACKED_IDS)
              : [],
            lastBannerShownId:
              typeof parsed.lastBannerShownId === 'string' ? parsed.lastBannerShownId : null,
          };
        }
      } catch {
        // Fall back to clean defaults
      }
    }
    this.hydrated = true;
    this.emit();
    return this.prefs;
  }

  private static async persist(): Promise<void> {
    const storage = await this.getStorage();
    if (!storage) return;
    try {
      await storage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
    } catch {
      // Non-fatal
    }
  }

  public static async setEnabled(enabled: boolean): Promise<void> {
    await this.hydrate();
    this.prefs = { ...this.prefs, enabled };
    this.emit();
    await this.persist();
  }

  public static async markRead(id: string): Promise<void> {
    await this.hydrate();
    if (!id || this.prefs.readIds.includes(id)) return;
    this.prefs = {
      ...this.prefs,
      readIds: [id, ...this.prefs.readIds].slice(0, MAX_TRACKED_IDS),
    };
    this.emit();
    await this.persist();
  }

  public static async dismiss(id: string): Promise<void> {
    await this.hydrate();
    if (!id || this.prefs.dismissedIds.includes(id)) return;
    this.prefs = {
      ...this.prefs,
      dismissedIds: [id, ...this.prefs.dismissedIds].slice(0, MAX_TRACKED_IDS),
      readIds: this.prefs.readIds.includes(id)
        ? this.prefs.readIds
        : [id, ...this.prefs.readIds].slice(0, MAX_TRACKED_IDS),
    };
    this.emit();
    await this.persist();
  }

  public static async markDeliveredToOs(ids: string[]): Promise<void> {
    await this.hydrate();
    if (ids.length === 0) return;
    const merged = Array.from(new Set([...ids, ...this.prefs.deliveredOsIds])).slice(
      0,
      MAX_TRACKED_IDS
    );
    this.prefs = { ...this.prefs, deliveredOsIds: merged };
    this.emit();
    await this.persist();
  }

  public static async markBannerShown(id: string): Promise<void> {
    await this.hydrate();
    if (this.prefs.lastBannerShownId === id) return;
    this.prefs = { ...this.prefs, lastBannerShownId: id };
    this.emit();
    await this.persist();
  }

  public static async markAllRead(ids: string[]): Promise<void> {
    await this.hydrate();
    if (ids.length === 0) return;
    const merged = Array.from(new Set([...ids, ...this.prefs.readIds])).slice(0, MAX_TRACKED_IDS);
    this.prefs = { ...this.prefs, readIds: merged };
    this.emit();
    await this.persist();
  }

  private static async getStorage(): Promise<KeyValueStorage | null> {
    if (this.storageOverride) return this.storageOverride;
    try {
      const mod = await import('@react-native-async-storage/async-storage');
      return (mod.default || mod) as unknown as KeyValueStorage;
    } catch {
      return null;
    }
  }
}
