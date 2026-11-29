import { Tabs } from "expo-router";
import {
  ArrowRightLeft,
  BarChart3,
  LayoutDashboard,
  Wallet,
} from "lucide-react-native";
import React from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Colors } from "@/constants/colors";

export default function TabLayout() {
  const insets = useSafeAreaInsets();

  return (
    <View
      className="bg-appBackground"
      style={{ flex: 1, paddingTop: insets.top }}
    >
      <Tabs
        // Android back returns to the previously visited tab (e.g. Dashboard →
        // View report → back → Dashboard) instead of always jumping to the first tab.
        backBehavior="history"
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: Colors.primary,
          tabBarInactiveTintColor: Colors.textMuted,
          tabBarStyle: {
            backgroundColor: Colors.surface,
            borderTopColor: Colors.border,
            ...Platform.select({
              ios: {
                backgroundColor: Colors.surface,
              },
            }),
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: "Dashboard",
            tabBarIcon: ({ color }) => (
              <LayoutDashboard size={24} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="transactions"
          options={{
            title: "Transactions",
            tabBarIcon: ({ color }) => (
              <ArrowRightLeft size={24} color={color} />
            ),
          }}
        />
        <Tabs.Screen
          name="budgets"
          options={{
            title: "Planning",
            tabBarIcon: ({ color }) => <Wallet size={24} color={color} />,
          }}
        />
        <Tabs.Screen
          name="reports"
          options={{
            title: "Reports",
            tabBarIcon: ({ color }) => <BarChart3 size={24} color={color} />,
          }}
        />
      </Tabs>
    </View>
  );
}
