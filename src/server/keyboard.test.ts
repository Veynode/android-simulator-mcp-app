import { expect, test } from "bun:test";

import { agoIn, isEnglish } from "./keyboard";

test("knows the language of the keyboard, or else of the device", () => {
  expect(isEnglish("mSubtypeId=617035939 mSubtypeLocale=zh_CN\nen-AU\nen-US\n")).toBe(false);
  expect(isEnglish("mSubtypeId=-1282387319 mSubtypeLocale=en\nzh-Hans-CN\nen-US\n")).toBe(true);
  expect(isEnglish("zh-Hans-CN\nen-US\n")).toBe(false);
  expect(isEnglish("\nen-US\n")).toBe(true);
});

test("knows how long ago an app read the clipboard", () => {
  expect(agoIn("READ_CLIPBOARD: allow; time=+1h2m3s45ms ago")).toBe(3_723_045);
  expect(agoIn("READ_CLIPBOARD: allow; time=+9ms ago; rejectTime=+1s0ms ago")).toBe(9);
  expect(agoIn("No operations.")).toBe(Infinity);
});
