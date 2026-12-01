/**
 * Daily Tracker OS Notification Controls & Theme-Matched Alert Digest UI
 *
 * - Real notifications are delivered OUTSIDE the app to Android & iOS system
 *   Notification Center & Lock Screen via `NativeDailyNotifications` (works
 *   even when the app is closed via OS Background Fetch + Scheduled Alarms).
 * - Inside `My Daily Radar`, displays clean Light/Dark theme-matched OS alert
 *   controls + latest notification preview matching the app's exact design system.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Keyboard,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { AppIcon } from './AppIcons';
import {
  DailyTrackerNotificationService,
  buildDailyTrackerNotifications,
  type DailyNotificationPrefs,
  type DailyTrackerNotification,
} from '../services/DailyTrackerNotificationService';
import {
  NativeDailyNotifications,
  type OsNotificationPermissionState,
} from '../services/NativeDailyNotifications';
import {
  TenderRadarService,
  sanitizeRadarKeyword,
  type TenderRadarState,
} from '../services/TenderRadarService';
import type { DeconstructedBidDoc } from '../types/index';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const GEM_MARK_IMG = require('../assets/gem-mark.png');

interface NotificationCardProps {
  notification: DailyTrackerNotification;
  onOpenBid?: (bid: DeconstructedBidDoc) => void;
  onDismiss?: () => void;
  showQuickTrackBar?: boolean;
  onQuickTrackKeyword?: (keyword: string) => void;
}

export const ChatGptNotificationCard: React.FC<NotificationCardProps> = ({
  notification,
  onOpenBid,
  onDismiss,
  showQuickTrackBar = false,
  onQuickTrackKeyword,
}) => {
  const { colors } = useTheme();
  const [quickInput, setQuickInput] = useState('');

  const handleTrackSubmit = () => {
    const clean = sanitizeRadarKeyword(quickInput);
    if (!clean || !onQuickTrackKeyword) return;
    Keyboard.dismiss();
    onQuickTrackKeyword(clean);
    setQuickInput('');
  };

  return (
    <View style={styles.cardOuter}>
      <Pressable
        unstable_pressDelay={0}
        onPress={() => {
          void DailyTrackerNotificationService.markRead(notification.id);
          if (notification.bid && onOpenBid) {
            onOpenBid(notification.bid);
          }
        }}
        style={({ pressed }) => [
          styles.notifCard,
          {
            backgroundColor: colors.surfaceSubtle,
            borderColor: colors.borderSubtle,
            opacity: pressed ? 0.9 : 1,
          },
        ]}
        accessibilityLabel={`${notification.appLabel}: ${notification.title}`}
      >
        <View
          style={[
            styles.appIconTile,
            { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
          ]}
        >
          <Image source={GEM_MARK_IMG} style={styles.appIconImg} resizeMode="contain" />
        </View>

        <View style={styles.notifBodyCol}>
          <View style={styles.notifHeaderRow}>
            <Text style={[styles.appLabelText, { color: colors.textPrimary }]} numberOfLines={1}>
              {notification.appLabel}
            </Text>
            <View style={styles.notifHeaderRight}>
              <Text style={[styles.timeAgoText, { color: colors.textMuted }]}>
                {notification.timeAgoLabel}
              </Text>
              {onDismiss ? (
                <Pressable
                  onPress={onDismiss}
                  hitSlop={10}
                  unstable_pressDelay={0}
                  style={styles.dismissHit}
                  accessibilityLabel="Dismiss notification"
                >
                  <Text style={[styles.dismissText, { color: colors.textMuted }]}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <Text style={[styles.notifTitle, { color: colors.textPrimary }]} numberOfLines={2}>
            {notification.title}
          </Text>

          <Text style={[styles.notifBody, { color: colors.textSecondary }]} numberOfLines={3}>
            {notification.body}
          </Text>

          {notification.bid ? (
            <View style={styles.notifFooterRow}>
              <Text style={[styles.notifCtaLink, { color: colors.primary }]}>
                Inspect tender ›
              </Text>
              {!notification.isRead ? (
                <View style={[styles.unreadPill, { backgroundColor: colors.primaryTint }]}>
                  <Text style={[styles.unreadPillText, { color: colors.primary }]}>NEW</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </Pressable>

      {/* Theme-matched inline quick-track bar */}
      {showQuickTrackBar && onQuickTrackKeyword ? (
        <View
          style={[
            styles.quickReplyBar,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <TextInput
            value={quickInput}
            onChangeText={setQuickInput}
            onSubmitEditing={handleTrackSubmit}
            returnKeyType="send"
            placeholder="Track another keyword (e.g. Solar, UPS)…"
            placeholderTextColor={colors.textMuted}
            style={[styles.quickReplyInput, { color: colors.textPrimary }]}
          />
          <Pressable
            onPress={handleTrackSubmit}
            disabled={!quickInput.trim()}
            hitSlop={8}
            unstable_pressDelay={0}
            style={({ pressed }) => [
              styles.quickReplySendBtn,
              { opacity: !quickInput.trim() ? 0.4 : pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.quickReplySendText, { color: colors.primary }]}>Track</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

interface DailyTrackerNotificationFeedProps {
  radar: TenderRadarState;
  onSelectBid: (bid: DeconstructedBidDoc) => void;
}

/**
 * Embedded OS Notification Center Settings + Theme-Matched Latest Digest inside My Daily Radar.
 */
export const DailyTrackerNotificationFeed: React.FC<DailyTrackerNotificationFeedProps> = ({
  radar,
  onSelectBid,
}) => {
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<DailyNotificationPrefs>(() =>
    DailyTrackerNotificationService.getPrefs()
  );
  const [permStatus, setPermStatus] = useState<OsNotificationPermissionState>('undetermined');
  const [testSentBanner, setTestSentBanner] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<boolean>(false);

  useEffect(() => {
    void DailyTrackerNotificationService.hydrate().then(setPrefs);
    void NativeDailyNotifications.getPermissionStatus().then(setPermStatus);
    return DailyTrackerNotificationService.subscribe(setPrefs);
  }, []);

  const notifications = useMemo(
    () => buildDailyTrackerNotifications(radar, prefs),
    [radar, prefs]
  );

  const topNotification = notifications[0];
  const isOsActive = prefs.enabled && permStatus === 'granted';

  const handleToggleOsAlerts = useCallback(async () => {
    if (!prefs.enabled || permStatus !== 'granted') {
      const grantedStatus = await NativeDailyNotifications.requestPermission();
      setPermStatus(grantedStatus);
      if (grantedStatus === 'unavailable') {
        Alert.alert(
          'Rebuild App for OS Notifications',
          'Phone Notification Center alerts require the latest installed APK/IPA build with native notification support.'
        );
        return;
      }
      if (grantedStatus !== 'granted') {
        Alert.alert(
          'Notification Permission Needed',
          'Enable notifications in your phone Settings so GeM Daily Tracker can alert you in Notification Center even when the app is closed.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) },
          ]
        );
        return;
      }
      await DailyTrackerNotificationService.setEnabled(true);
      await NativeDailyNotifications.registerBackgroundSync();
      await NativeDailyNotifications.syncScheduledAlarms(radar);
    } else {
      await DailyTrackerNotificationService.setEnabled(false);
    }
  }, [prefs.enabled, permStatus, radar]);

  const handleSendTestOsAlert = useCallback(async () => {
    const res = await NativeDailyNotifications.sendTestOsNotification(topNotification);
    setPermStatus(res.status);
    if (!res.ok) {
      if (res.status === 'unavailable') {
        Alert.alert(
          'Rebuild App for OS Notifications',
          'Phone Notification Center alerts require the latest installed APK/IPA build with native notification support.'
        );
        return;
      }
      Alert.alert(
        'Enable Phone Notifications',
        'Please allow notifications in Settings to receive alerts in your phone Notification Center.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) },
        ]
      );
      return;
    }
    setTestSentBanner(true);
    setTimeout(() => setTestSentBanner(false), 4000);
  }, [topNotification]);

  const handleQuickTrack = useCallback(
    (keyword: string) => {
      const merged = Array.from(new Set([...radar.config.keywords, keyword])).slice(0, 6);
      void TenderRadarService.saveConfig({ keywords: merged }, true);
    },
    [radar.config.keywords]
  );

  return (
    <View style={styles.feedWrap}>
      {/* Phone Notification Center Status & Controls */}
      <View style={styles.feedHeaderRow}>
        <Pressable
          unstable_pressDelay={0}
          onPress={() => void handleToggleOsAlerts()}
          hitSlop={6}
          style={[
            styles.alertTogglePill,
            {
              backgroundColor: isOsActive ? colors.successTint : colors.primaryTint,
              borderColor: isOsActive ? colors.success : colors.primary,
            },
          ]}
        >
          <AppIcon
            name="bell"
            color={isOsActive ? colors.success : colors.primary}
            size={13}
          />
          <Text
            style={[
              styles.alertToggleText,
              { color: isOsActive ? colors.success : colors.primary },
            ]}
          >
            {isOsActive ? 'Phone Alerts On' : 'Enable Phone Alerts'}
          </Text>
        </Pressable>

        <View style={styles.feedHeaderActions}>
          <Pressable
            unstable_pressDelay={0}
            onPress={() => void handleSendTestOsAlert()}
            hitSlop={6}
            style={[
              styles.miniGhostBtn,
              { backgroundColor: colors.surfaceSubtle, borderColor: colors.borderSubtle },
            ]}
          >
            <Text style={[styles.miniGhostText, { color: colors.textPrimary }]}>
              {testSentBanner ? 'Sent to Shade ✓' : 'Test Alert'}
            </Text>
          </Pressable>
          {notifications.length > 1 ? (
            <Pressable
              unstable_pressDelay={0}
              onPress={() => setExpanded((prev) => !prev)}
              hitSlop={6}
              style={[
                styles.miniGhostBtn,
                { backgroundColor: colors.surfaceSubtle, borderColor: colors.borderSubtle },
              ]}
            >
              <Text style={[styles.miniGhostText, { color: colors.primary }]}>
                {expanded ? 'Less' : `All (${notifications.length})`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Text style={[styles.osStatusCaption, { color: colors.textMuted }]}>
        {isOsActive
          ? 'Sends alerts to Notification Center & Lock Screen even when closed (new matches, 24h/3h closing reminders & 9 AM daily check).'
          : 'Tap Enable Phone Alerts to get lock-screen & Notification Center alerts even when the app is not running.'}
      </Text>

      {/* Theme-Matched Latest Alert Card(s) */}
      {prefs.enabled && notifications.length > 0 ? (
        <View style={styles.feedCardsList}>
          {(expanded ? notifications.slice(0, 4) : notifications.slice(0, 1)).map((notif, idx) => (
            <ChatGptNotificationCard
              key={notif.id}
              notification={notif}
              onOpenBid={onSelectBid}
              onDismiss={() => void DailyTrackerNotificationService.dismiss(notif.id)}
              showQuickTrackBar={idx === 0 && radar.config.keywords.length < 6}
              onQuickTrackKeyword={handleQuickTrack}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  cardOuter: {
    width: '100%',
    gap: 6,
  },
  notifCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 11,
  },
  appIconTile: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    padding: 6,
  },
  appIconImg: {
    width: '100%',
    height: '100%',
  },
  notifBodyCol: {
    flex: 1,
  },
  notifHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  appLabelText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: -0.1,
    flexShrink: 1,
  },
  notifHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timeAgoText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  dismissHit: {
    paddingHorizontal: 2,
  },
  dismissText: {
    fontSize: 12,
    fontWeight: '700',
  },
  notifTitle: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  notifBody: {
    fontSize: 13,
    lineHeight: 18.5,
    fontWeight: '400',
  },
  notifFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 7,
  },
  notifCtaLink: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  unreadPill: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  unreadPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  quickReplyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 8,
    minHeight: 40,
    gap: 8,
  },
  quickReplyInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 7,
  },
  quickReplySendBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  quickReplySendText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  feedWrap: {
    marginBottom: 12,
  },
  feedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 5,
  },
  alertTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minHeight: 30,
  },
  alertToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  feedHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniGhostBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minHeight: 30,
    justifyContent: 'center',
  },
  miniGhostText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  osStatusCaption: {
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 8,
  },
  feedCardsList: {
    gap: 8,
  },
});
