// AsyncStorage has no native module under Jest; use the library's official mock.
// (Needed because services/ai/gemini.ts -> shared/uat/recorder.ts -> shared/uat/storage.ts imports it.)
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
