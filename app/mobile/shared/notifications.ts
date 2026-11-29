/**
 * System (local) notifications for budget warnings and achieved goals, so an
 * alert is not missed when the user is not looking at the Dashboard - or is
 * not in the app at all.
 *
 * Local notifications only (no push server): they are created on the device
 * at the moment the alert is created.
 */
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { AlertMessage } from "@/shared/types/finance";

const CHANNEL_ID = "alerts";
let setupDone: Promise<boolean> | null = null;

/** Notification handler, Android channel and permission. Safe to call often. */
export function setupNotifications(): Promise<boolean> {
  if (setupDone) return setupDone;
  setupDone = (async () => {
    try {
      Notifications.setNotificationHandler({
        // Also show the banner while the app is open.
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
          name: "Budget and goal alerts",
          importance: Notifications.AndroidImportance.HIGH,
        });
      }
      const current = await Notifications.getPermissionsAsync();
      if (current.granted) return true;
      if (!current.canAskAgain) return false;
      const asked = await Notifications.requestPermissionsAsync();
      return asked.granted;
    } catch (e) {
      console.log("[notifications] setup failed", e);
      return false;
    }
  })();
  return setupDone;
}

/** Shows an alert from the app as a system notification. Never throws. */
export async function notifyAlert(
  alert: Pick<AlertMessage, "type" | "title" | "message"> & { relatedId?: string },
): Promise<void> {
  try {
    if (!(await setupNotifications())) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: alert.title,
        body: alert.message,
        data: { type: alert.type, relatedId: alert.relatedId ?? null },
        ...(Platform.OS === "android" ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: null, // immediately
    });
  } catch (e) {
    console.log("[notifications] could not show notification", e);
  }
}

/** Route to open when a notification of this alert type is tapped. */
export function routeForAlertType(type: unknown): { pathname: "/budgets"; params: { tab: string } } | null {
  if (type === "budget_exceeded" || type === "budget_near_limit") {
    return { pathname: "/budgets", params: { tab: "budgets" } };
  }
  if (type === "goal_achieved") {
    return { pathname: "/budgets", params: { tab: "goals" } };
  }
  return null;
}
