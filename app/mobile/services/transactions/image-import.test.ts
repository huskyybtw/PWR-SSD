import { __setAiFetchForTests } from "@/services/ai/ai-client";
import { okResponse } from "@/services/ai/test-helpers";
import { processReceiptWithAI } from "./ocr-reader";

describe("Service Layer: processReceiptWithAI", () => {
  let mockAI: any;
  let mockImportTransactionsFn: jest.Mock;

  beforeEach(() => {
    mockAI = jest.fn().mockResolvedValue(
      okResponse({
            amount: 37.02,
            date: "2015-03-27",
            description: "Biedronka",
          }),
    );

    __setAiFetchForTests(mockAI);

    mockImportTransactionsFn = jest.fn().mockResolvedValue({
      imported: [
        {
          amount: 37.02,
          date: "2015-03-27",
          description: "Biedronka",
          type: "expense",
        },
      ],
      skipped: [],
    });
  });

  afterEach(() => __setAiFetchForTests(null));

  it("should successfully pass receipt data from the AI down to the import handler", async () => {
    const result = await processReceiptWithAI(
      "fake-base64-string",
      "image/jpeg",
      mockImportTransactionsFn,
    );

    expect(mockAI).toHaveBeenCalledTimes(1);

    expect(mockImportTransactionsFn).toHaveBeenCalledWith([
      {
        amount: 37.02,
        date: "2015-03-27",
        description: "Biedronka",
        type: "expense",
      },
    ]);

    expect(result.amount).toBe(37.02);
    expect(result.description).toBe("Biedronka");
  });

  it("should reject and throw if downward pipeline flags a duplicate status", async () => {
    mockImportTransactionsFn.mockResolvedValue({
      imported: [],
      skipped: [{ amount: 37.02, description: "Biedronka" }],
    });

    await expect(
      processReceiptWithAI(
        "fake-base64-string",
        "image/jpeg",
        mockImportTransactionsFn,
      ),
    ).rejects.toThrow("This receipt transaction has already been imported.");
  });
});
