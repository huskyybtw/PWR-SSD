import {
  generateJsonWithRetry,
  type AiProgress,
  type JsonSchema,
} from "@/services/ai/ai-client";
import {
  categoryHint,
  categorySchema,
  VERBATIM_HINT,
  ImportTransactionsFn,
  normalizeAmount,
  normalizeDate,
  pickCategory,
  RawImportedTransaction,
  todayIso,
} from "./ai-shared";

interface ReceiptJson {
  amount?: number | string;
  date?: string;
  description?: string;
  category?: string | null;
}

export interface AiImportOptions {
  categories?: string[];
  onProgress?: (progress: AiProgress) => void;
}

export async function processReceiptWithAI(
  base64Data: string,
  mimeType: string,
  importTransactionsFn: ImportTransactionsFn,
  options: AiImportOptions = {},
) {
  const { categories, onProgress } = options;

  const properties = {
    amount: {
      type: "number",
      description: "Total amount paid (SUMA / DO ZAPŁATY), positive number in PLN",
    },
    date: { type: "string", description: "Purchase date, YYYY-MM-DD" },
    description: {
      type: "string",
      description: "Store / merchant name exactly as printed, e.g. BIEDRONKA",
    },
    ...categorySchema(categories),
  };
  const schema: JsonSchema = {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };

  const parsed = await generateJsonWithRetry<ReceiptJson>({
    input: {
      file: { base64: base64Data, mimeType, filename: "receipt" },
      prompt:
        "Carefully read this shopping receipt (usually Polish, amounts in PLN). " +
        "Extract the TOTAL amount paid (SUMA / SUMA PLN / DO ZAPŁATY, not a single line item), " +
        "the purchase date and the store/merchant name." +
        VERBATIM_HINT +
        categoryHint(categories),
    },
    schema,
    onProgress,
  });

  const amount = normalizeAmount(parsed.amount);
  if (amount === null) {
    throw new Error(
      "Could not find the total amount on this receipt. Try a sharper photo.",
    );
  }

  const rawTxData: RawImportedTransaction = {
    amount,
    description: parsed.description?.trim() || "Scanned Receipt",
    date: normalizeDate(parsed.date) ?? todayIso(),
    type: "expense",
  };
  const category = pickCategory(parsed.category ?? undefined, categories);
  if (category) rawTxData.category = category;

  const result = await importTransactionsFn([rawTxData]);

  if (result.skipped.length > 0) {
    throw new Error("This receipt transaction has already been imported.");
  }

  return result.imported[0];
}
