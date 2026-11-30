/**
 * Real Android & iOS OS Notification Center + Background Fetch Bridge
 *
 * Delivers GeM Daily Tracker alerts OUTSIDE the app directly to the phone's
 * system Notification Center & Lock Screen — even when the app is closed:
 * 1. Android Notification Channel (HIGH importance, heads-up + lock screen) &
 *    iOS UNUserNotificationCenter permissions.
 * 2. OS Background Fetch task (`expo-task-manager` + `expo-background-fetch`)
 *    that wakes up periodically when the app is not running, queries
 *    `bidplus.gem.gov.in` directly for tracked keywords + watched corrigenda,
 *    and pushes real system notifications when new tenders or updates appear.
 * 3. Exact OS-scheduled local alarms for Closing Soon (24h & 3h before closing)
 *    and Daily 9:00 AM Radar Briefs (guaranteed to fire even under Doze).
 * 4. Tap-to-open deep linking from Notification Center directly to the tender.
 */

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import { TenderRadarService, type TenderRadarState } from './TenderRadarService';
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

export type OsNotificationPermissionState = 'granted' | 'denied' | 'undetermined';

// Ensure real OS notifications appear cleanly on lock screen & shade even if app is open
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
} catch {
  // Non-fatal in non-native environments
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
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

async function presentOsNotification(notif: DailyTrackerNotification): Promise<void> {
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
        bid: notif.bid ?? null,
      },
      ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
    },
    trigger: null, // Immediate OS Notification Center delivery
  });
}

// Register background task at top level so Android WorkManager / iOS BGAppRefreshTask
// can wake up and deliver real OS notifications even when the app is NOT running.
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
  // Safe no-op in non-native environments
}

export class NativeDailyNotifications {
  private static initialized = false;
  private static syncTimer: ReturnType<typeof setTimeout> | null = null;

  public static async getPermissionStatus(): Promise<OsNotificationPermissionState> {
    try {
      const perms = await Notifications.getPermissionsAsync();
      if (perms.granted) return 'granted';
      if (perms.canAskAgain === false) return 'denied';
      return 'undetermined';
    } catch {
      return 'undetermined';
    }
  }

  public static async requestPermission(): Promise<OsNotificationPermissionState> {
    try {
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
      return 'undetermined';
    }
  }

  public static async registerBackgroundSync(): Promise<boolean> {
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
          minimumInterval: 60 * 30, // Every ~30 min when OS permits (WorkManager / BGAppRefresh)
          stopOnTerminate: false,   // Keep firing on Android even after app is swiped away!
          startOnBoot: true,        // Survive device reboots on Android
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  public static async unregisterBackgroundSync(): Promise<void> {
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(GEM_DAILY_RADAR_BG_TASK);
      if (registered) {
        await BackgroundFetch.unregisterTaskAsync(GEM_DAILY_RADAR_BG_TASK);
      }
    } catch {
      // Non-fatal
    }
  }

  /**
   * Delivers newly discovered unread high-priority alerts (Corrigenda, Closing Soon,
   * New Radar Matches) directly to the phone's OS Notification Center without duplicates.
   */
  public static async deliverFreshOsAlerts(radar: TenderRadarState): Promise<number> {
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
        await presentOsNotification(item);
        newlyDelivered.push(item.id);
      } catch {
        // Continue with remaining alerts
      }
    }

    if (newlyDelivered.length > 0) {
      await DailyTrackerNotificationService.markDeliveredToOs(newlyDelivered);
    }
    return newlyDelivered.length;
  }

  /**
   * Schedules real OS local alarms for:
   * - Exact Closing Soon alerts (24h & 3h before closing) on watched/tracked tenders
   * - Daily 9:00 AM Morning Radar Brief when keywords are configured
   * All scheduled alerts fire in Notification Center even when the app is completely closed.
   */
  public static async syncScheduledAlarms(radar: TenderRadarState): Promise<void> {
    const prefs = await DailyTrackerNotificationService.hydrate();
    try {
      // Clear previously scheduled GeM future alarms cleanly before re-scheduling
      const existing = await Notifications.getAllScheduledNotificationsAsync();
      for (const req of existing) {
        if (
          req.identifier === DAILY_BRIEF_NOTIF_ID ||
          req.identifier.startsWith('gem-closing-')
        ) {
          await Notifications.cancelScheduledNotificationAsync(req.identifier).catch(() => undefined);
        }
      }

      if (!prefs.enabled) return;
      const perm = await this.getPermissionStatus();
      if (perm !== 'granted') return;

      await ensureAndroidChannel();

      // 1. Schedule exact Closing-Soon OS notifications (24h & 3h before deadline)
      const closingPlans = buildScheduledClosingAlerts(radar);
      for (const plan of closingPlans) {
        await Notifications.scheduleNotificationAsync({
          identifier: plan.identifier,
          content: {
            title: plan.title,
            subtitle: 'GeM Daily Tracker',
            body: plan.body,
            sound: 'default',
            data: {
              bidNumber: plan.bidNumber,
              bid: plan.bid,
            },
            ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
          },
          trigger: {
            date: new Date(plan.triggerAtMs),
            ...(Platform.OS === 'android' ? { channelId: GEM_NOTIF_CHANNEL_ID } : {}),
          },
        }).catch(() => undefined);
      }

      // 2. Schedule Daily 9:00 AM Repeating Radar Check notification when keywords exist
      if (radar.config.keywords.length > 0) {
        const kwList = radar.config.keywords.slice(0, 3).join(', ');
        const extra = radar.config.keywords.length > 3 ? ` +${radar.config.keywords.length - 3} more` : '';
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
    } catch {
      // Non-fatal in environments without native scheduler
    }
  }

  /**
   * Fires a real Android/iOS OS Notification Center alert in 2 seconds so the user
   * can verify lock-screen & notification shade delivery outside the app.
   */
  public static async sendTestOsNotification(
    sample?: DailyTrackerNotification | null
  ): Promise<{ ok: boolean; status: OsNotificationPermissionState }> {
    const status = await this.requestPermission();
    if (status !== 'granted') {
      return { ok: false, status };
    }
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
          bid: sample?.bid ?? null,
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

  /**
   * Bootstraps OS permissions, background fetch registration, and debounced
   * schedule syncing whenever Radar keywords or watched tenders change.
   */
  public static async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const prefs = await DailyTrackerNotificationService.hydrate();
    await ensureAndroidChannel();

    if (prefs.enabled) {
      const status = await this.getPermissionStatus();
      if (status === 'granted') {
        await this.registerBackgroundSync();
        const radar = await TenderRadarService.hydrate();
        await this.syncScheduledAlarms(radar);
      }
    }

    const scheduleDebouncedSync = (radar: TenderRadarState) => {
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => {
        void this.deliverFreshOsAlerts(radar);
        void this.syncScheduledAlarms(radar);
      }, 1200);
    };

    TenderRadarService.subscribe((nextRadar) => {
      scheduleDebouncedSync(nextRadar);
    });

    DailyTrackerNotificationService.subscribe((nextPrefs) => {
      if (nextPrefs.enabled) {
        void this.registerBackgroundSync();
        scheduleDebouncedSync(TenderRadarService.getState());
      } else {
        void this.unregisterBackgroundSync();
        void this.syncScheduledAlarms(TenderRadarService.getState());
      }
    });
  }

  /**
   * Subscribes to OS Notification Center taps (both background/warm & cold-start launches)
   * and routes the user directly to the tapped tender.
   */
  public static subscribeNotificationTaps(
    onOpenBid: (bid: DeconstructedBidDoc) => void
  ): () => void {
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification?.request?.content?.data as
        | { bid?: DeconstructedBidDoc | null; notificationId?: string }
        | undefined;
      if (data?.notificationId) {
        void DailyTrackerNotificationService.markRead(data.notificationId);
      }
      if (data?.bid && typeof data.bid === 'object' && data.bid.bidNumber) {
        onOpenBid(data.bid);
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
