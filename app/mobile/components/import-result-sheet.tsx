import { CheckCircle2, Info } from "lucide-react-native";
import React from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

import { BottomSheet } from "@/components/bottom-sheet";
import { TransactionRow } from "@/components/transaction-row";
import { Colors } from "@/constants/colors";
import { Transaction } from "@/shared/types/finance";

export type ImportResult = {
  kind: "receipt" | "statement";
  imported: Transaction[];
  /** rows that were already in the app */
  skipped: number;
};

/**
 * Shown after a receipt/statement import: lists exactly what was added (with
 * dates), so imported transactions from earlier months are visible even
 * though the Transactions list shows the current month.
 */
export function ImportResultSheet({
  result,
  onShowInList,
  onClose,
}: {
  result: ImportResult | null;
  onShowInList: (imported: Transaction[]) => void;
  onClose: () => void;
}) {
  const imported = result?.imported ?? [];
  const nothingNew = !!result && imported.length === 0;

  const title = nothingNew
    ? "Nothing new"
    : result?.kind === "receipt"
      ? "Receipt added"
      : `${imported.length} transaction${imported.length === 1 ? "" : "s"} imported`;

  return (
    <BottomSheet
      name="import_result"
      visible={!!result}
      onClose={onClose}
      sheetClassName="bg-appSurface-elevated rounded-t-3xl px-5 pt-5 pb-8 max-h-[85%]"
    >
          <View className="flex-row items-center gap-3 mb-2">
            {nothingNew ? (
              <Info size={24} color={Colors.accent} />
            ) : (
              <CheckCircle2 size={24} color={Colors.primary} />
            )}
            <Text className="flex-1 text-[20px] font-[700] text-appText">{title}</Text>
          </View>

          <Text className="text-[13px] text-appText-secondary mb-4">
            {nothingNew
              ? `All ${result?.skipped} transaction${result?.skipped === 1 ? " was" : "s were"} already in the app, so nothing was added.`
              : result && result.skipped > 0
                ? `${result.skipped} already in the app ${result.skipped === 1 ? "was" : "were"} skipped.`
                : "Check that the amounts and dates are correct."}
          </Text>

          {imported.length > 0 && (
            <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
              {imported.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} />
              ))}
            </ScrollView>
          )}

          <View className="flex-row gap-3 mt-4">
            {imported.length > 0 && (
              <TouchableOpacity
                className="flex-1 h-12 items-center justify-center rounded-2xl border border-appBorder-light"
                onPress={() => onShowInList(imported)}
              >
                <Text className="text-appText font-semibold">Show in list</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              className="flex-1 h-12 items-center justify-center rounded-2xl bg-appPrimary"
              onPress={onClose}
            >
              <Text className="text-white font-bold">Done</Text>
            </TouchableOpacity>
          </View>
    </BottomSheet>
  );
}
