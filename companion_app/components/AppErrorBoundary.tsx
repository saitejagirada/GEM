/**
 * Top-Level React ErrorBoundary for Production Crash Recovery
 *
 * Catches unexpected runtime/render exceptions (e.g., malformed upstream GeM
 * payloads) and presents a clean "Reload App" recovery screen instead of
 * terminating the process.
 */

import React from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  resetCounter: number;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  public state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    resetCounter: 0,
  };

  public static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    const raw = error?.message ? String(error.message) : 'Unexpected display error';
    return {
      hasError: true,
      errorMessage: raw.slice(0, 180),
    };
  }

  public componentDidCatch(error: Error): void {
    if (__DEV__) {
      console.warn('AppErrorBoundary caught error:', error?.message);
    }
  }

  private handleReload = (): void => {
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      resetCounter: prev.resetCounter + 1,
    }));
  };

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <SafeAreaView style={styles.root}>
          <View style={styles.card}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>GOVT TENDERS</Text>
            </View>
            <Text style={styles.title}>Something went wrong</Text>
            <Text style={styles.body}>
              An unexpected error interrupted this screen. Your saved bookmarks, profile, and
              Company Vault files are safe on your device.
            </Text>
            {this.state.errorMessage ? (
              <View style={styles.detailBox}>
                <Text style={styles.detailText} numberOfLines={3}>
                  {this.state.errorMessage}
                </Text>
              </View>
            ) : null}
            <Pressable
              style={({ pressed }) => [styles.reloadBtn, pressed && { opacity: 0.8 }]}
              onPress={this.handleReload}
              accessibilityRole="button"
              accessibilityLabel="Reload App"
            >
              <Text style={styles.reloadBtnText}>Reload App</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      );
    }

    return (
      <React.Fragment key={this.state.resetCounter}>{this.props.children}</React.Fragment>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F3F5F7',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CDD5DC',
    padding: 22,
    alignItems: 'center',
  },
  badge: {
    backgroundColor: '#0A0A0A',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 14,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#24313D',
    marginBottom: 8,
    textAlign: 'center',
  },
  body: {
    fontSize: 13.5,
    lineHeight: 19,
    color: '#596773',
    textAlign: 'center',
    marginBottom: 14,
  },
  detailBox: {
    width: '100%',
    backgroundColor: '#F7F8F9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E6EA',
    padding: 10,
    marginBottom: 16,
  },
  detailText: {
    fontSize: 11.5,
    color: '#596773',
    fontFamily: 'monospace',
  },
  reloadBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: 8,
    backgroundColor: '#0B4F71',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reloadBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
});
