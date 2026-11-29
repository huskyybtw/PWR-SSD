const mockNotifications = {
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: jest.fn(async () => "id"),
  AndroidImportance: { HIGH: 4 },
};
jest.mock("expo-notifications", () => mockNotifications);

describe("alert notifications", () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it("shows a budget alert as an immediate system notification", async () => {
    const { notifyAlert } = require("./notifications");
    await notifyAlert({
      type: "budget_near_limit",
      title: "Budget Near Limit",
      message: 'Your "going out" budget is at 83%.',
      relatedId: "b1",
    });
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: "Budget Near Limit",
          body: 'Your "going out" budget is at 83%.',
          data: { type: "budget_near_limit", relatedId: "b1" },
        }),
        trigger: null,
      }),
    );
  });

  it("does nothing when notifications are not allowed", async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
    const { notifyAlert } = require("./notifications");
    await notifyAlert({ type: "goal_achieved", title: "Goal Achieved!", message: "Done" });
    expect(mockNotifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it("opens the matching Planning tab when tapped", () => {
    const { routeForAlertType } = require("./notifications");
    expect(routeForAlertType("budget_exceeded")).toEqual({ pathname: "/budgets", params: { tab: "budgets" } });
    expect(routeForAlertType("goal_achieved")).toEqual({ pathname: "/budgets", params: { tab: "goals" } });
    expect(routeForAlertType("something")).toBeNull();
  });
});
