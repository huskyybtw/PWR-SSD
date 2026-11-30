import { __setAiFetchForTests } from "@/services/ai/ai-client";
import { okResponse } from "@/services/ai/test-helpers";
import { processStatementWithAI } from "./statement-analyzer";

describe("Service Layer: processStatementWithAI against PKO Statement", () => {
  let mockAI: any;
  let mockImportTransactionsFn: jest.Mock;

  beforeEach(() => {
    mockAI = jest.fn().mockResolvedValue(
      okResponse({
            transactions: [
              {
                amount: 30.0,
                date: "2021-10-01",
                description: "OPŁ. ZA KARTĘ ZGODNIE Z TPIO",
                type: "expense",
              },
              {
                amount: 107.95,
                date: "2021-10-03",
                description: "www.allegro.pl Allegro",
                type: "expense",
              },
              {
                amount: 1457.49,
                date: "2021-10-06",
                description:
                  "WPLATA DO ZUS MARIUSZ WOJCIECHOWSKI RAD/RACH. VAT",
                type: "income",
              },
            ],
          }),
    );

    __setAiFetchForTests(mockAI);

    mockImportTransactionsFn = jest.fn().mockResolvedValue({
      imported: [
        {
          id: "1",
          amount: 30.0,
          date: "2021-10-01",
          description: "OPŁ. ZA KARTĘ",
        },
        {
          id: "2",
          amount: 107.95,
          date: "2021-10-03",
          description: "www.allegro.pl",
        },
        {
          id: "3",
          amount: 1457.49,
          date: "2021-10-06",
          description: "WPLATA DO ZUS",
        },
      ],
      skipped: [],
    });
  });

  afterEach(() => __setAiFetchForTests(null));

  it("should parse multiple rows from PKO statement output payload and pass it down to import engine", async () => {
    const result = await processStatementWithAI(
      "fake-statement-base64",
      "application/pdf",
      mockImportTransactionsFn,
    );

    expect(mockAI).toHaveBeenCalledTimes(1);

    expect(mockImportTransactionsFn).toHaveBeenCalledWith([
      {
        amount: 30.0,
        date: "2021-10-01",
        description: "OPŁ. ZA KARTĘ ZGODNIE Z TPIO",
        type: "expense",
      },
      {
        amount: 107.95,
        date: "2021-10-03",
        description: "www.allegro.pl Allegro",
        type: "expense",
      },
      {
        amount: 1457.49,
        date: "2021-10-06",
        description: "WPLATA DO ZUS MARIUSZ WOJCIECHOWSKI RAD/RACH. VAT",
        type: "income",
      },
    ]);

    expect(result.imported.length).toBe(3);
    expect(result.skipped.length).toBe(0);
  });
});
