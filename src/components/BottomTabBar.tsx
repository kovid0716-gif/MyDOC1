import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme/theme';

export interface TabItem<T extends string> {
  key: T;
  label: string;
  renderIcon: (color: string, active: boolean) => React.ReactNode;
}

interface BottomTabBarProps<T extends string> {
  tabs: TabItem<T>[];
  activeTab: T;
  onSelectTab: (tab: T) => void;
}

export function BottomTabBar<T extends string>({
  tabs,
  activeTab,
  onSelectTab,
}: BottomTabBarProps<T>) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        { paddingBottom: Math.max(insets.bottom, 8) },
      ]}
    >
      {tabs.map((tab) => {
        const active = tab.key === activeTab;
        const color = active ? COLORS.primaryDark : COLORS.textSecondary;
        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.tabItem}
            onPress={() => onSelectTab(tab.key)}
            activeOpacity={0.75}
          >
            <View
              style={[
                styles.iconPill,
                active && styles.iconPillActive,
              ]}
            >
              {tab.renderIcon(color, active)}
            </View>
            <Text
              style={[styles.label, active && styles.labelActive]}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    paddingHorizontal: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    gap: 3,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  iconPillActive: {
    backgroundColor: COLORS.primarySoft,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  labelActive: {
    color: COLORS.primaryDark,
    fontWeight: '700',
  },
});
