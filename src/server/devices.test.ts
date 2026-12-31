import { expect, test } from "bun:test";

import { avdsIn, connectedIn, inPlaceOf, isOnItsWay, type Known, pick, screenIn, systemIn } from "./devices";

test("takes the names of emulators from between the emulator's news", () => {
  expect(avdsIn("INFO    | Storing crashdata in: /tmp\nPixel_9\nMedium.Phone-36\n")).toEqual([
    "Pixel_9",
    "Medium.Phone-36",
  ]);
});

test("leaves out devices that adb cannot use", () => {
  const said = `List of devices attached
emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:1
R5CT1234               unauthorized usb:1-1 transport_id:2
emulator-5556          offline transport_id:3
192.168.1.5:5555       device product:husky model:Pixel_8_Pro device:husky transport_id:4
`;
  expect(connectedIn(said)).toEqual([
    { serial: "emulator-5554", model: "sdk gphone64 arm64" },
    { serial: "192.168.1.5:5555", model: "Pixel 8 Pro" },
  ]);
});

test("knows Android's version from an emulator that is off", () => {
  expect(systemIn("path=/x\ntarget=android-36\n")).toBe("Android 16");
  expect(systemIn("target=android-36.1")).toBe("Android 16");
  expect(systemIn("target=android-30")).toBe("Android 11");
  expect(systemIn("target=Google Inc.:Google APIs:24")).toBe("Android");
});

test("a screen that the person has changed counts as it is now", () => {
  const said = `Physical size: 1080x2424
Override size: 1080x1920
Physical density: 420
Override density: 480
    mCurrentRotation=ROTATION_270`;
  expect(screenIn(said)).toEqual({ width: 360, height: 640, rotation: 3 });
  expect(screenIn("Physical size: 1080x2424\nPhysical density: 420\n mRotation=1 x")).toEqual({
    width: 411,
    height: 923,
    rotation: 1,
  });
});

test("an agent means the device it names, else the only one that runs", () => {
  const one = (name: string, running: boolean): Known => ({
    id: `avd:${name}`,
    name: name.replaceAll("_", " "),
    system: "Android 16",
    running,
    isReal: false,
    ...(running && { serial: `serial-${name}` }),
  });
  const [a, b, off] = [one("Pixel_8", true), one("Pixel_9", true), one("Tablet", false)];
  expect(pick([a, b, off], "pixel_9")).toBe(b);
  expect(pick([a, b, off], "serial-Pixel_8")).toBe(a);
  expect(pick([a, off], undefined)).toBe(a);
  expect(() => pick([a, b, off], undefined)).toThrow("Pixel 8 (serial-Pixel_8), Pixel 9 (serial-Pixel_9)");
  expect(() => pick([off], undefined)).toThrow("No device runs");
});

test("does not start an emulator beside one that runs, unless another is asked for", () => {
  const one = (id: string, running: boolean, isReal = false): Known => ({ id, name: id, system: "", running, isReal });
  const [on, off, phone] = [one("avd:a", true), one("avd:b", false), one("device:c", true, true)];
  expect(inPlaceOf([on, off], off)).toBe(on);
  expect(inPlaceOf([on, off], off, true)).toBeUndefined();
  expect(inPlaceOf([phone, off], off)).toBeUndefined();
  // Not the one that another chat is at, while there is one that none is at.
  const free = one("avd:d", true);
  expect(inPlaceOf([on, free, off], off, false, (id) => id === on.id)).toBe(free);
  expect(inPlaceOf([on, off], off, false, () => true)).toBe(on);
});

test("waits only for an emulator that was started and has neither ended nor taken too long", () => {
  expect(isOnItsWay("", 60_000)).toBe(true);
  expect(isOnItsWay("The emulator ended before it was ready", 60_000)).toBe(false);
  expect(isOnItsWay("", 600_000)).toBe(false);
});
