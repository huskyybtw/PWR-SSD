import React from "react";
import { ModalProps, Pressable, StyleSheet, View } from "react-native";

import { AppModal } from "@/components/app-modal";

const DEFAULT_SHEET =
  "bg-appSurface-elevated rounded-t-3xl px-5 pt-5 pb-10 max-h-[85%]";

/**
 * Bottom sheet used for every drawer/dialog in the app. Closes with
 * - the sheet's own X button (rendered by the caller),
 * - a tap on the dimmed area above the sheet,
 * - the Android back button.
 * With `dismissible={false}` (e.g. while an import is running) only code can close it.
 */
export function BottomSheet({
  name,
  visible,
  onClose,
  dismissible = true,
  animationType = "slide",
  sheetClassName = DEFAULT_SHEET,
  children,
}: {
  /** Name used by the UAT recorder (see AppModal). */
  name: string;
  visible: boolean;
  onClose: () => void;
  dismissible?: boolean;
  animationType?: ModalProps["animationType"];
  sheetClassName?: string;
  children: React.ReactNode;
}) {
  const close = () => {
    if (dismissible) onClose();
  };

  return (
    <AppModal
      name={name}
      visible={visible}
      transparent
      animationType={animationType}
      onRequestClose={close}
    >
      <View className="flex-1 justify-end">
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.6)" }]}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View className={sheetClassName}>{children}</View>
      </View>
    </AppModal>
  );
}
