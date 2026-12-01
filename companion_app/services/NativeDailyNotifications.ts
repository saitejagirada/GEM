/**
 * Real Android & iOS OS Notification Center + Background Fetch Bridge
 *
 * - Safely lazy-loads `expo-notifications`, `expo-task-manager`, and
 *   `expo-background-fetch` via guarded `require()` so the app NEVER crashes
 *   at startup even on dev builds/runtimes without those native modules linked.
 * - Avoids feedback loops by tracking exact `enabled` transitions and a
 *   lightweight schedule signature so startup & state updates stay 0ms fast.
 * - Delivers GeM Daily Tracker alerts OUTSIDE the app to Android & iOS system
 *   Notification Center & Lock Screen — even when the app is closed.
 */

import { Platform } from 'react-native';
import { TenderRadarService, type TenderRadarState } from './TenderRadarService';
import { GeMLiveSyncService } from './GeMLiveSyncService';
import {
  DailyTrackerNotificationService,
  buildDailyTrackerNotifications,
  buildScheduledClosingAlerts,
  type DailyTrackerNotification,
} from './DailyTrackerNotificationService';
import type { DeconstructedBidDoc } from '../types/index';

export const GEM_DAILY_RADAR_BG_TASK = 'gem-daily-radar-background-fetch';
export const GEM_NOTIF_CHANNEL_ID = 'gem-daily-tracker';
const DAILY_BRIEF_NOTIF_ID = 'gem-daily-radar-morning-brief';

export type OsNotificationPermissionState = 'granted' | 'denied' | 'undetermined' | 'unavailable';

type NotificationsMod = typeof import('expo-notifications');
type TaskManagerMod = typeof import('expo-task-manager');
type BackgroundFetchMod = typeof import('expo-background-fetch');

let cachedNotifications: NotificationsMod | null | undefined;
let cachedTaskManager: TaskManagerMod | null | undefined;
let cachedBackgroundFetch: BackgroundFetchMod | null | undefined;
let handlerConfigured = false;
let taskDefined = false;

function hasExpoNativeModule(moduleName: string): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: (name: string) => unknown;
    };
    if (typeof core?.requireOptionalNativeModule === 'function') {
      return Boolean(core.requireOptionalNativeModule(moduleName));
    }
  } catch {
    // Ignore when expo-modules-core is absent (e.g., Node unit tests)
  }
  return false;
}

function getNotificationsModule(): NotificationsMod | null {
  if (cachedNotifications !== undefined) return cachedNotifications;
  // Check native module presence BEFORE require('expo-notifications') because
  // expo-notifications calls requireNativeModule('ExpoPushTokenManager') at load time.
  if (!hasExpoNativeModule('ExpoPushTokenManager')) {
    cachedNotifications = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-notifications') as NotificationsMod;
    cachedNotifications = mod && typeof mod.getPermissionsAsync === 'function' ? mod : null;
  } catch {
    cachedNotifications = null;
  }
  return cachedNotifications;
}

function getTaskManagerModule(): TaskManagerMod | null {
  if (cachedTaskManager !== undefined) return cachedTaskManager;
  if (!hasExpoNativeModule('ExpoTaskManager')) {
    cachedTaskManager = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-task-manager') as TaskManagerMod;
    cachedTaskManager = mod && typeof mod.defineTask === 'function' ? mod : null;
  } catch {
    cachedTaskManager = null;
  }
  return cachedTaskManager;
}

function getBackgroundFetchModule(): BackgroundFetchMod | null {
  if (cachedBackgroundFetch !== undefined) return cachedBackgroundFetch;
  if (!hasExpoNativeModule('ExpoBackgroundFetch')) {
    cachedBackgroundFetch = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-background-fetch') as BackgroundFetchMod;
    cachedBackgroundFetch = mod && typeof mod.registerTaskAsync === 'function' ? mod : null;
  } catch {
    cachedBackgroundFetch = null;
  }
  return cachedBackgroundFetch;
}

function ensureNotificationHandler(): void {
  if (handlerConfigured) return;
  const Notifications = getNotificationsModule();
  if (!Notifications) return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch {
    // Non-fatal
  }
}

export function defineDailyRadarBackgroundTaskSafely(): void {
  if (taskDefined) return;
  const TaskManager = getTaskManagerModule();
  const BackgroundFetch = getBackgroundFetchModule();
  if (!TaskManager || !BackgroundFetch) return;
  taskDefined = true;

  try {
    if (!TaskManager.isTaskDefined(GEM_DAILY_RADAR_BG_TASK)) {
      TaskManager.defineTask(GEM_DAILY_RADAR_BG_TASK, async () => {
        try {
          const [prefs, radar] = await Promise.all([
            DailyTrackerNotificationService.hydrate(),
            TenderRadarService.hydrate(),
          ]);
          if (!prefs.enabled) {
            return BackgroundFetch.BackgroundFetchResult.NoData;
          }
          if (radar.config.keywords.length === 0 && radar.watched.length === 0) {
            return BackgroundFetch.BackgroundFetchResult.NoData;
          }

          const updatedRadar =
            radar.config.keywords.length > 0
              ? await TenderRadarService.refreshRadar(true)
              : radar;
          if (updatedRadar.watched.length > 0) {
            await TenderRadarService.checkWatchedCorrigenda().catch(() => undefined);
          }

          const freshState = TenderRadarService.getState();
          const deliveredCount = await NativeDailyNotifications.deliverFreshOsAlerts(freshState);
          await NativeDailyNotifications.syncScheduledAlarms(freshState);

          return deliveredCount > 0
            ? BackgroundFetch.BackgroundFetchResult.NewData
            : BackgroundFetch.BackgroundFetchResult.NoData;
        } catch {
          return BackgroundFetch.BackgroundFetchResult.Failed;
        }
      });
    }
  } catch {
    // Safe no-op when native TaskManager isn't linked
  }
}

// Safely register background task at module load (never throws if native modules are absent)
defineDailyRadarBackgroundTaskSafely();

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const Notifications = getNotificationsModule();
  if (!Notifications) return;
  try {
    await Notifications.setNotificationChannelAsync(GEM_NOTIF_CHANNEL_ID, {
      name: 'GeM Daily Tracker',
      description: 'Live GeM tender alerts, closing-soon deadlines & corrigenda',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 220, 140, 220],
      lightColor: '#0B4F71',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
      showBadge: true,
    });
  } catch {
    // Non-fatal
  }
}

async function presentOsNotification(notif: DailyTrackerNotification): Promise<boolean> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return false;
  ensureNotificationHandler();
  await ensureAndroidChannel();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: notif.title,
      subtitle: 'GeM Daily Tracker',
      body: notif.body,
      sound: 'default',
      data: {
        notificationId: notif.id,
        bidNumber: notif.bid?.bidNumber ?? '',
      },
      ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
    },
    trigger: null,
  });
  return true;
}

async function resolveBidByNumber(bidNumber: string): Promise<DeconstructedBidDoc | null> {
  const norm = bidNumber.trim().toLowerCase();
  if (!norm) return null;

  const radar = await TenderRadarService.hydrate().catch(() => TenderRadarService.getState());
  const watchedMatch = radar.watched.find(
    (w) => w.bid?.bidNumber?.trim().toLowerCase() === norm
  );
  if (watchedMatch?.bid) return watchedMatch.bid;

  for (const bucket of Object.values(radar.byKeyword)) {
    const found = bucket?.bids?.find((b) => b?.bidNumber?.trim().toLowerCase() === norm);
    if (found) return found;
  }

  const liveMatch = GeMLiveSyncService.getBidById(bidNumber);
  if (liveMatch) return liveMatch;

  const lookup = await GeMLiveSyncService.lookupBidOnPortal(bidNumber).catch(() => []);
  return lookup[0] ?? null;
}

function computeScheduleSignature(radar: TenderRadarState, enabled: boolean): string {
  if (!enabled) return 'disabled';
  const kws = radar.config.keywords.join('|');
  const watchedSig = radar.watched
    .slice(0, 12)
    .map((w) => `${w.bid.bidNumber}:${w.bid.closingTimeUtc}`)
    .join(',');
  return `on:${kws}#${watchedSig}`;
}

export class NativeDailyNotifications {
  private static initialized = false;
  private static syncTimer: ReturnType<typeof setTimeout> | null = null;
  private static isSyncingAlarms = false;
  private static lastScheduleSignature = '';
  private static lastEnabledState: boolean | null = null;

  public static isNativeSupported(): boolean {
    return getNotificationsModule() !== null;
  }

  public static async getPermissionStatus(): Promise<OsNotificationPermissionState> {
    const Notifications = getNotificationsModule();
    if (!Notifications) return 'unavailable';
    try {
      const perms = await Notifications.getPermissionsAsync();
      if (perms.granted) return 'granted';
      if (perms.canAskAgain === false) return 'denied';
      return 'undetermined';
    } catch {
      return 'unavailable';
    }
  }

  public static async requestPermission(): Promise<OsNotificationPermissionState> {
    const Notifications = getNotificationsModule();
    if (!Notifications) return 'unavailable';
    try {
      ensureNotificationHandler();
      await ensureAndroidChannel();
      const current = await Notifications.getPermissionsAsync();
      if (current.granted) return 'granted';
      const asked = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
      if (asked.granted) return 'granted';
      return asked.canAskAgain === false ? 'denied' : 'undetermined';
    } catch {
      return 'unavailable';
    }
  }

  public static async registerBackgroundSync(): Promise<boolean> {
    const TaskManager = getTaskManagerModule();
    const BackgroundFetch = getBackgroundFetchModule();
    if (!TaskManager || !BackgroundFetch) return false;
    defineDailyRadarBackgroundTaskSafely();
    try {
      const status = await BackgroundFetch.getStatusAsync();
      if (
        status === BackgroundFetch.BackgroundFetchStatus.Restricted ||
        status === BackgroundFetch.BackgroundFetchStatus.Denied
      ) {
        return false;
      }
      const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(GEM_DAILY_RADAR_BG_TASK);
      if (!alreadyRegistered) {
        await BackgroundFetch.registerTaskAsync(GEM_DAILY_RADAR_BG_TASK, {
          minimumInterval: 60 * 30, // Every ~30 min via WorkManager / BGAppRefreshTask
          stopOnTerminate: false,
          startOnBoot: true,
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  public static async unregisterBackgroundSync(): Promise<void> {
    const TaskManager = getTaskManagerModule();
    const BackgroundFetch = getBackgroundFetchModule();
    if (!TaskManager || !BackgroundFetch) return;
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(GEM_DAILY_RADAR_BG_TASK);
      if (registered) {
        await BackgroundFetch.unregisterTaskAsync(GEM_DAILY_RADAR_BG_TASK);
      }
    } catch {
      // Non-fatal
    }
  }

  public static async deliverFreshOsAlerts(radar: TenderRadarState): Promise<number> {
    if (!this.isNativeSupported()) return 0;
    const prefs = await DailyTrackerNotificationService.hydrate();
    if (!prefs.enabled) return 0;

    const perm = await this.getPermissionStatus();
    if (perm !== 'granted') return 0;

    const alreadyDelivered = new Set(prefs.deliveredOsIds);
    const list = buildDailyTrackerNotifications(radar, prefs);
    const toDeliver = list
      .filter((n) => !n.isRead && n.priority >= 85 && !alreadyDelivered.has(n.id))
      .slice(0, 3);

    if (toDeliver.length === 0) return 0;

    const newlyDelivered: string[] = [];
    for (const item of toDeliver) {
      try {
        const sent = await presentOsNotification(item);
        if (sent) newlyDelivered.push(item.id);
      } catch {
        // Continue with remaining alerts
      }
    }

    if (newlyDelivered.length > 0) {
      await DailyTrackerNotificationService.markDeliveredToOs(newlyDelivered);
    }
    return newlyDelivered.length;
  }

  public static async syncScheduledAlarms(
    radar: TenderRadarState,
    force = false
  ): Promise<void> {
    const Notifications = getNotificationsModule();
    if (!Notifications || this.isSyncingAlarms) return;

    const prefs = await DailyTrackerNotificationService.hydrate();
    const signature = computeScheduleSignature(radar, prefs.enabled);
    if (!force && signature === this.lastScheduleSignature) {
      return;
    }

    this.isSyncingAlarms = true;
    try {
      const existing = await Notifications.getAllScheduledNotificationsAsync();
      const existingGemIds = existing
        .map((req) => req.identifier)
        .filter((id) => id === DAILY_BRIEF_NOTIF_ID || id.startsWith('gem-closing-'))
        .sort();

      if (!prefs.enabled) {
        for (const id of existingGemIds) {
          await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
        }
        this.lastScheduleSignature = signature;
        return;
      }

      const perm = await this.getPermissionStatus();
      if (perm !== 'granted') return;

      // Cap to top 6 soonest deadlines to keep Android AlarmManager lightweight
      const closingPlans = buildScheduledClosingAlerts(radar).slice(0, 6);
      const desiredIds = [
        ...closingPlans.map((p) => p.identifier),
        ...(radar.config.keywords.length > 0 ? [DAILY_BRIEF_NOTIF_ID] : []),
      ].sort();

      // Skip redundant cancel + reschedule IPC on repeat cold starts when OS alarms already match
      if (
        !force &&
        existingGemIds.length === desiredIds.length &&
        existingGemIds.every((id, idx) => id === desiredIds[idx])
      ) {
        this.lastScheduleSignature = signature;
        return;
      }

      for (const id of existingGemIds) {
        await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
      }

      ensureNotificationHandler();
      await ensureAndroidChannel();

      for (const plan of closingPlans) {
        const secondsUntil = Math.max(60, Math.floor((plan.triggerAtMs - Date.now()) / 1000));
        await Notifications.scheduleNotificationAsync({
          identifier: plan.identifier,
          content: {
            title: plan.title,
            subtitle: 'GeM Daily Tracker',
            body: plan.body,
            sound: 'default',
            data: {
              bidNumber: plan.bidNumber,
            },
            ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
          },
          trigger: {
            seconds: secondsUntil,
            repeats: false,
            ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
          },
        }).catch(() => undefined);
      }

      if (radar.config.keywords.length > 0) {
        const kwList = radar.config.keywords.slice(0, 3).join(', ');
        const extra =
          radar.config.keywords.length > 3 ? ` +${radar.config.keywords.length - 3} more` : '';
        await Notifications.scheduleNotificationAsync({
          identifier: DAILY_BRIEF_NOTIF_ID,
          content: {
            title: 'GeM Daily Radar · Morning Tender Check',
            subtitle: 'GeM Daily Tracker',
            body: `Check today's new live GeM tenders for ${kwList}${extra} and review closing deadlines.`,
            sound: 'default',
            data: { openRadar: true },
            ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
          },
          trigger: {
            hour: 9,
            minute: 0,
            repeats: true,
            ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
          },
        }).catch(() => undefined);
      }

      this.lastScheduleSignature = signature;
    } catch {
      // Non-fatal
    } finally {
      this.isSyncingAlarms = false;
    }
  }

  public static async sendTestOsNotification(
    sample?: DailyTrackerNotification | null
  ): Promise<{ ok: boolean; status: OsNotificationPermissionState }> {
    const Notifications = getNotificationsModule();
    if (!Notifications) {
      return { ok: false, status: 'unavailable' };
    }
    const status = await this.requestPermission();
    if (status !== 'granted') {
      return { ok: false, status };
    }
    ensureNotificationHandler();
    await ensureAndroidChannel();
    const title = sample?.title || 'GeM Daily Tracker Active';
    const body =
      sample?.body ||
      'OS notifications are active. New matching GeM tenders, closing deadlines, and corrigenda will appear here even when the app is closed.';
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        subtitle: 'GeM Daily Tracker',
        body,
        sound: 'default',
        data: {
          bidNumber: sample?.bid?.bidNumber ?? '',
        },
        ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
      },
      trigger: {
        seconds: 2,
        ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
      },
    });
    return { ok: true, status: 'granted' };
  }

  public static async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!this.isNativeSupported()) return;

    ensureNotificationHandler();
    const prefs = await DailyTrackerNotificationService.hydrate();
    this.lastEnabledState = prefs.enabled;
    await ensureAndroidChannel();

    if (prefs.enabled) {
      const status = await this.getPermissionStatus();
      if (status === 'granted') {
        await this.registerBackgroundSync();
        const radar = await TenderRadarService.hydrate();
        await this.syncScheduledAlarms(radar);
      }
    }

    const scheduleDebouncedSync = (radar: TenderRadarState, forceSchedule = false) => {
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => {
        void this.deliverFreshOsAlerts(radar);
        void this.syncScheduledAlarms(radar, forceSchedule);
      }, 1500);
    };

    TenderRadarService.subscribe((nextRadar) => {
      scheduleDebouncedSync(nextRadar);
    });

    // Only react when `enabled` genuinely toggles (never re-trigger on read/dismiss/deliveredOsIds!)
    DailyTrackerNotificationService.subscribe((nextPrefs) => {
      if (nextPrefs.enabled === this.lastEnabledState) return;
      this.lastEnabledState = nextPrefs.enabled;
      if (nextPrefs.enabled) {
        void this.registerBackgroundSync();
        scheduleDebouncedSync(TenderRadarService.getState(), true);
      } else {
        void this.unregisterBackgroundSync();
        void this.syncScheduledAlarms(TenderRadarService.getState(), true);
      }
    });
  }

  public static subscribeNotificationTaps(
    onOpenBid: (bid: DeconstructedBidDoc) => void
  ): () => void {
    const Notifications = getNotificationsModule();
    if (!Notifications) return () => undefined;

    const handleResponse = (response: import('expo-notifications').NotificationResponse | null) => {
      const data = response?.notification?.request?.content?.data as
        | { bid?: DeconstructedBidDoc | null; bidNumber?: string; notificationId?: string }
        | undefined;
      if (data?.notificationId) {
        void DailyTrackerNotificationService.markRead(data.notificationId);
      }
      if (data?.bid && typeof data.bid === 'object' && data.bid.bidNumber) {
        onOpenBid(data.bid);
        return;
      }
      if (typeof data?.bidNumber === 'string' && data.bidNumber.trim()) {
        void resolveBidByNumber(data.bidNumber).then((resolved) => {
          if (resolved) onOpenBid(resolved);
        });
      }
    };

    Notifications.getLastNotificationResponseAsync()
      .then(handleResponse)
      .catch(() => undefined);

    const sub = Notifications.addNotificationResponseReceivedListener(handleResponse);
    return () => {
      try {
        sub.remove();
      } catch {
        // Safe cleanup
      }
    };
  }
}
