/**
 * ChatGPT-Style Daily Tracker Notification UI
 *
 * Clean, minimal, iOS/ChatGPT-inspired rich notification cards & floating
 * slide-down toast banner for My Daily Tender Radar:
 * - Left rounded app icon tile (official GeM mark)
 * - Right header: "GeM Daily Tracker" + subtle timestamp ("Just now", "2m ago")
 * - Bold conversational title + clean multi-line digest body
 * - Optional inline quick-track input bar ("Track another keyword…  Send")
 * - Zero infinite animation loops (1-shot spring slide-in/out only)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Keyboard,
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
  TenderRadarService,
  sanitizeRadarKeyword,
  type TenderRadarState,
} from '../services/TenderRadarService';
import type { DeconstructedBidDoc } from '../types/index';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const GEM_MARK_IMG = require('../assets/gem-mark.png');

interface NotificationCardProps {
  notification: DailyTrackerNotification;
  elevatedDark?: boolean;
  onOpenBid?: (bid: DeconstructedBidDoc) => void;
  onDismiss?: () => void;
  showQuickTrackBar?: boolean;
  onQuickTrackKeyword?: (keyword: string) => void;
}

export const ChatGptNotificationCard: React.FC<NotificationCardProps> = ({
  notification,
  elevatedDark = true,
  onOpenBid,
  onDismiss,
  showQuickTrackBar = false,
  onQuickTrackKeyword,
}) => {
  const { colors, isDark } = useTheme();
  const [quickInput, setQuickInput] = useState('');

  // Sleek ChatGPT-like dark obsidian card on floating toasts & dark mode;
  // crisp high-contrast dark-slate card or clean elevated card inline
  const useObsidian = elevatedDark || isDark;
  const cardBg = useObsidian ? '#1C1D22' : colors.surface;
  const cardBorder = useObsidian ? 'rgba(255,255,255,0.12)' : colors.borderSubtle;
  const iconTileBg = useObsidian ? '#2A2C34' : colors.surfaceSubtle;
  const primaryText = useObsidian ? '#F8FAFC' : colors.textPrimary;
  const secondaryText = useObsidian ? '#D1D5DB' : colors.textSecondary;
  const mutedText = useObsidian ? '#9CA3AF' : colors.textMuted;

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
            backgroundColor: cardBg,
            borderColor: cardBorder,
            opacity: pressed ? 0.92 : 1,
          },
        ]}
        accessibilityLabel={`${notification.appLabel}: ${notification.title}`}
      >
        <View style={[styles.appIconTile, { backgroundColor: iconTileBg }]}>
          <Image source={GEM_MARK_IMG} style={styles.appIconImg} resizeMode="contain" />
        </View>

        <View style={styles.notifBodyCol}>
          <View style={styles.notifHeaderRow}>
            <Text style={[styles.appLabelText, { color: primaryText }]} numberOfLines={1}>
              {notification.appLabel}
            </Text>
            <View style={styles.notifHeaderRight}>
              <Text style={[styles.timeAgoText, { color: mutedText }]}>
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
                  <Text style={[styles.dismissText, { color: mutedText }]}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <Text style={[styles.notifTitle, { color: primaryText }]} numberOfLines={2}>
            {notification.title}
          </Text>

          <Text style={[styles.notifBody, { color: secondaryText }]} numberOfLines={4}>
            {notification.body}
          </Text>

          {notification.bid ? (
            <View style={styles.notifFooterRow}>
              <Text style={[styles.notifCtaLink, { color: useObsidian ? '#60A5FA' : colors.primary }]}>
                Tap to inspect tender ›
              </Text>
              {!notification.isRead ? (
                <View style={[styles.unreadPill, { backgroundColor: useObsidian ? 'rgba(96,165,250,0.18)' : colors.primaryTint }]}>
                  <Text style={[styles.unreadPillText, { color: useObsidian ? '#93C5FD' : colors.primary }]}>
                    NEW
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </Pressable>

      {/* Optional ChatGPT-style inline quick-reply bar to add a tracked keyword right from the alert */}
      {showQuickTrackBar && onQuickTrackKeyword ? (
        <View
          style={[
            styles.quickReplyBar,
            {
              backgroundColor: useObsidian ? '#131418' : colors.surfaceSubtle,
              borderColor: cardBorder,
            },
          ]}
        >
          <TextInput
            value={quickInput}
            onChangeText={setQuickInput}
            onSubmitEditing={handleTrackSubmit}
            returnKeyType="send"
            placeholder="Track another keyword (e.g. Solar, UPS)…"
            placeholderTextColor={mutedText}
            style={[styles.quickReplyInput, { color: primaryText }]}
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
            <Text style={[styles.quickReplySendText, { color: useObsidian ? '#3B82F6' : colors.primary }]}>
              Track
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

interface DailyTrackerToastBannerProps {
  onOpenBid: (bid: DeconstructedBidDoc) => void;
}

/**
 * Floating top slide-down ChatGPT-style notification toast mounted in App.tsx.
 * Fires once per unseen high-priority Daily Tracker alert (or on user preview),
 * auto-dismisses cleanly, and keeps the UI thread 100% idle at rest.
 */
export const DailyTrackerToastBanner: React.FC<DailyTrackerToastBannerProps> = ({
  onOpenBid,
}) => {
  const [activeNotif, setActiveNotif] = useState<DailyTrackerNotification | null>(null);
  const translateY = useRef(new Animated.Value(-180)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideBanner = useCallback(() => {
    if (autoHideTimerRef.current) {
      clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -180,
        duration: 210,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(() => setActiveNotif(null));
  }, [translateY, opacity]);

  const showBanner = useCallback(
    (notif: DailyTrackerNotification) => {
      if (autoHideTimerRef.current) {
        clearTimeout(autoHideTimerRef.current);
      }
      setActiveNotif(notif);
      translateY.setValue(-160);
      opacity.setValue(0);
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          friction: 7,
          tension: 120,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();

      autoHideTimerRef.current = setTimeout(() => {
        hideBanner();
      }, 7500);
    },
    [translateY, opacity, hideBanner]
  );

  useEffect(() => {
    let mounted = true;
    void DailyTrackerNotificationService.hydrate();

    const maybeTriggerToast = (radar: TenderRadarState, prefs: DailyNotificationPrefs) => {
      if (!mounted || !prefs.enabled) return;
      const list = buildDailyTrackerNotifications(radar, prefs);
      // Only auto-toast high-priority unread notifications (New Matches, Closing Soon, Corrigenda)
      const candidate = list.find(
        (n) => !n.isRead && n.priority >= 85 && n.id !== prefs.lastBannerShownId
      );
      if (candidate) {
        void DailyTrackerNotificationService.markBannerShown(candidate.id);
        showBanner(candidate);
      }
    };

    const unsubRadar = TenderRadarService.subscribe((nextRadar) => {
      maybeTriggerToast(nextRadar, DailyTrackerNotificationService.getPrefs());
    });
    const unsubPreview = DailyTrackerNotificationService.subscribePreview((previewNotif) => {
      if (mounted) showBanner(previewNotif);
    });

    return () => {
      mounted = false;
      unsubRadar();
      unsubPreview();
      if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    };
  }, [showBanner]);

  if (!activeNotif) return null;

  return (
    <View pointerEvents="box-none" style={styles.toastOverlay}>
      <Animated.View
        style={[
          styles.toastWrap,
          {
            opacity,
            transform: [{ translateY }],
          },
        ]}
      >
        <ChatGptNotificationCard
          notification={activeNotif}
          elevatedDark={true}
          onOpenBid={(bid) => {
            hideBanner();
            onOpenBid(bid);
          }}
          onDismiss={() => {
            void DailyTrackerNotificationService.dismiss(activeNotif.id);
            hideBanner();
          }}
        />
      </Animated.View>
    </View>
  );
};

interface DailyTrackerNotificationFeedProps {
  radar: TenderRadarState;
  onSelectBid: (bid: DeconstructedBidDoc) => void;
}

/**
 * Embedded ChatGPT-style Daily Tracker Notifications section inside My Daily Radar.
 */
export const DailyTrackerNotificationFeed: React.FC<DailyTrackerNotificationFeedProps> = ({
  radar,
  onSelectBid,
}) => {
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<DailyNotificationPrefs>(() =>
    DailyTrackerNotificationService.getPrefs()
  );
  const [expanded, setExpanded] = useState<boolean>(false);

  useEffect(() => {
    void DailyTrackerNotificationService.hydrate().then(setPrefs);
    return DailyTrackerNotificationService.subscribe(setPrefs);
  }, []);

  const notifications = useMemo(
    () => buildDailyTrackerNotifications(radar, prefs),
    [radar, prefs]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const handleQuickTrack = useCallback(
    (keyword: string) => {
      const merged = Array.from(new Set([...radar.config.keywords, keyword])).slice(0, 6);
      void TenderRadarService.saveConfig({ keywords: merged }, true);
    },
    [radar.config.keywords]
  );

  const topNotification = notifications[0];

  return (
    <View style={styles.feedWrap}>
      {/* Compact Alerts Control Row */}
      <View style={styles.feedHeaderRow}>
        <Pressable
          unstable_pressDelay={0}
          onPress={() => void DailyTrackerNotificationService.setEnabled(!prefs.enabled)}
          hitSlop={6}
          style={[
            styles.alertTogglePill,
            {
              backgroundColor: prefs.enabled ? colors.primaryTint : colors.surfaceSubtle,
              borderColor: prefs.enabled ? colors.primary : colors.borderSubtle,
            },
          ]}
        >
          <AppIcon
            name="bell"
            color={prefs.enabled ? colors.primary : colors.textMuted}
            size={13}
          />
          <Text
            style={[
              styles.alertToggleText,
              { color: prefs.enabled ? colors.primary : colors.textSecondary },
            ]}
          >
            {prefs.enabled ? 'Alerts On' : 'Alerts Paused'}
          </Text>
          {prefs.enabled && unreadCount > 0 ? (
            <View style={[styles.countDot, { backgroundColor: colors.primary }]}>
              <Text style={[styles.countDotText, { color: colors.textInverse }]}>
                {unreadCount}
              </Text>
            </View>
          ) : null}
        </Pressable>

        <View style={styles.feedHeaderActions}>
          {topNotification && prefs.enabled ? (
            <Pressable
              unstable_pressDelay={0}
              onPress={() => DailyTrackerNotificationService.triggerBannerPreview(topNotification)}
              hitSlop={6}
              style={[
                styles.miniGhostBtn,
                { backgroundColor: colors.surfaceSubtle, borderColor: colors.borderSubtle },
              ]}
            >
              <Text style={[styles.miniGhostText, { color: colors.textPrimary }]}>
                Preview
              </Text>
            </Pressable>
          ) : null}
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
                {expanded ? 'Show less' : `All (${notifications.length})`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Clean ChatGPT-style Notification Card(s) */}
      {prefs.enabled && notifications.length > 0 ? (
        <View style={styles.feedCardsList}>
          {(expanded ? notifications.slice(0, 4) : notifications.slice(0, 1)).map((notif, idx) => (
            <ChatGptNotificationCard
              key={notif.id}
              notification={notif}
              elevatedDark={true}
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
  toastOverlay: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    zIndex: 95,
  },
  toastWrap: {
    width: '100%',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 10,
  },
  cardOuter: {
    width: '100%',
    gap: 6,
  },
  notifCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  appIconTile: {
    width: 40,
    height: 40,
    borderRadius: 11,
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
    fontSize: 13.5,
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
    fontSize: 12,
    fontWeight: '500',
  },
  dismissHit: {
    paddingHorizontal: 2,
  },
  dismissText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  notifTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 19.5,
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  notifBody: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '400',
  },
  notifFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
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
    borderRadius: 14,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 10,
    minHeight: 42,
    gap: 8,
  },
  quickReplyInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 8,
  },
  quickReplySendBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  quickReplySendText: {
    fontSize: 14,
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
    marginBottom: 8,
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
  countDot: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  countDotText: {
    fontSize: 10.5,
    fontWeight: '800',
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
  feedCardsList: {
    gap: 8,
  },
});
