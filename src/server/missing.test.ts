import { expect, test } from "bun:test";

import { noDevice, noSdk } from "./missing";

test("names the way of each system, and the image for its processor", () => {
  const mac = noSdk("darwin", "arm64").missing.ask;
  expect(mac).toContain("brew install --cask android-commandlinetools");
  expect(mac).toContain("google_apis;arm64-v8a");
  const windows = noSdk("win32", "x64").missing.ask;
  expect(windows).toContain("winget install Google.AndroidStudio");
  expect(windows).toContain("google_apis;x86_64");
  expect(noSdk("linux", "x64").missing.ask).toContain("~/Android/Sdk");
});

test("does not install an SDK again that is there", () => {
  const { ask } = noDevice("/sdk/platform-tools/adb", "arm64").missing;
  expect(ask).toContain("/sdk/platform-tools/adb");
  expect(ask).not.toContain("brew install");
});
