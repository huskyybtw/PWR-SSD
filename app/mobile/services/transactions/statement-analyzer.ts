import { generateJsonWithRetry, type JsonSchema } from "@/services/ai/ai-client";
import { TransactionType } from "@/shared/types/finance";
import {
  categoryHint,
  categorySchema,
  VERBATIM_HINT,
  ImportTransactionsFn,
  normalizeAmount,
  normalizeDate,
  pickCategory,
  RawImportedTransaction,
} from "./ai-shared";
import type { AiImportOptions } from "./ocr-reader";

export interface ExtractedStatementTransaction {
  amount: number;
  description: string;
  date: string;
  type: TransactionType;
  category?: string;
}

/**
 * Sends a base64 bank statement document to the AI and imports the extracted transactions.
 * Rows without a valid amount or date are dropped instead of being saved as 0 / today.
 */
export async function processStatementWithAI(
  base64Data: string,
  mimeType: string,
  importTransactionsFn: ImportTransactionsFn,
  options: AiImportOptions = {},
) {
  const { categories, onProgress } = options;

  const rowProperties = {
    amount: {
      type: "number",
      description: "The positive absolute amount of the transaction",
    },
    date: {
      type: "string",
      description: "Transaction (booking) date, YYYY-MM-DD",
    },
    description: {
      type: "string",
      description: "Counterparty / title exactly as printed, original language, not translated",
    },
    type: { type: "string", enum: ["expense", "income"] },
    ...categorySchema(categories),
  };
  const schema: JsonSchema = {
    type: "object",
    properties: {
      transactions: {
        type: "array",
        items: {
          type: "object",
          properties: rowProperties,
          required: Object.keys(rowProperties),
          additionalProperties: false,
        },
      },
    },
    required: ["transactions"],
    additionalProperties: false,
  };

  const parsed = await generateJsonWithRetry<{
    transactions?: (Partial<Omit<ExtractedStatementTransaction, "category">> & {
      category?: string | null;
    })[];
  }>({
    input: {
      file: {
        base64: base64Data,
        mimeType,
        filename: mimeType === "application/pdf" ? "statement.pdf" : "statement",
      },
      prompt:
        "Extract every individual transaction row from this bank statement (usually a Polish bank such as PKO BP, amounts in PLN). " +
        "Skip opening/closing balances and summary rows. For each row decide if it is an expense (outgoing, negative, 'obciążenie') " +
        "or income (incoming, positive, 'uznanie'), and capture the absolute amount, the date and the counterparty/description." +
        VERBATIM_HINT +
        categoryHint(categories),
    },
    schema,
    onProgress,
  });

  const rows: RawImportedTransaction[] = [];
  for (const tx of parsed.transactions ?? []) {
    const amount = normalizeAmount(tx.amount);
    const date = normalizeDate(tx.date);
    if (amount === null || date === null) continue;

    const row: RawImportedTransaction = {
      amount,
      description: tx.description?.trim() || "Bank Transaction",
      date,
      type: tx.type === "income" ? "income" : "expense",
    };
    const category = pickCategory(tx.category ?? undefined, categories);
    if (category) row.category = category;
    rows.push(row);
  }

  if (rows.length === 0) {
    throw new Error("No transactions found in this document.");
  }

  return await importTransactionsFn(rows);
}
