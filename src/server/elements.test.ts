import { expect, test } from "bun:test";

import { elementsIn, keyboardIn, uncovered } from "./elements";

const SIZE = { width: 1000, height: 2000 };
const node = (more: string, bounds: string, inside = "") =>
  `<node text="" resource-id="" class="android.view.View" package="com.example" content-desc="" checkable="false" checked="false" clickable="false" long-clickable="false" hint="" ${more} bounds="${bounds}">${inside}</node>`
    // The later of two is the one that is meant here.
    .replace(/<node [^>]*>/, (tag) => {
      const last = new Map([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
      return `<node ${[...last].map(([name, value]) => `${name}="${value}"`).join(" ")}>`;
    });
const screen = (inside: string, rotation = 0) =>
  `<?xml version='1.0'?><hierarchy rotation="${rotation}">${inside}</hierarchy>`;

test("a row is called what stands in it first, that is not told again, and what only holds others is left out", () => {
  const words = node('text="Wi-Fi &amp; more"', "[100,100][500,200]") + node('text="On"', "[100,200][500,300]");
  const row = node('clickable="true" class="android.widget.Button"', "[0,100][1000,300]", words);
  const { elements, app } = elementsIn(screen(node("", "[0,0][1000,2000]", row)), SIZE);
  expect(app).toBe("com.example");
  expect(elements.map(({ kind, label }) => [kind, label])).toEqual([
    ["Button", "Wi-Fi & more"],
    ["View", "On"],
  ]);
  expect(elements[0]).toMatchObject({ x: 0, y: 0.05, width: 1, height: 0.1 });
});

test("a field is called what it is for, and has what stands in it", () => {
  const field = node('class="android.widget.EditText" hint="Search" text="hello" clickable="true"', "[0,0][500,100]");
  expect(elementsIn(screen(field), SIZE).elements[0]).toMatchObject({ label: "Search", value: "hello" });
});

test("boxes are parts of the turned screen", () => {
  const { elements, size } = elementsIn(screen(node('text="A"', "[1000,0][2000,500]"), 1), SIZE);
  expect(size).toEqual({ width: 2000, height: 1000 });
  expect(elements[0]).toMatchObject({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
});

test("what lies under the keyboard cannot be meant", () => {
  const said = "    touchable region=SkRegion((0,1200,1000,1900)(0,1900,800,2000))\n    isVisible=true";
  const keyboard = keyboardIn(said);
  expect(keyboard).toEqual({ left: 0, top: 1200, right: 1000, bottom: 2000 });
  const found = elementsIn(screen(node('text="A"', "[0,100][500,200]") + node('text="B"', "[0,1300][500,1400]")), SIZE);
  expect(uncovered(found, keyboard).elements.map(({ kind, label }) => [kind, label])).toEqual([
    ["View", "A"],
    ["Keyboard", ""],
  ]);
  expect(keyboardIn(said.replace("true", "false"))).toBeUndefined();
});

test("no text of an app hides something, or makes up more", () => {
  const xml = screen(
    `<node text='say "hi" /><node text="Made up" ' class="android.widget.TextView" bounds="[0,0][500,100]" />` +
      `<node text="&#0;&#1114112;" class="android.widget.TextView" bounds="[0,100][500,200]" />`,
  );
  expect(elementsIn(xml, SIZE).elements.map(({ label }) => label)).toEqual([
    'say "hi" /><node text="Made up" ',
    "\0\ufffd",
  ]);
});

test("tells how deep things are in others that are told, and their states", () => {
  const button = node('text="Send" clickable="true" enabled="false"', "[0,0][500,100]");
  const list = node('scrollable="true"', "[0,0][1000,2000]", node("", "[0,0][1000,2000]", button));
  const { elements } = elementsIn(screen(node("", "[0,0][1000,2000]", list)), SIZE);
  expect(elements.map(({ label, depth, states }) => ({ label, depth, states }))).toEqual([
    { label: "", depth: 0, states: ["scrollable"] },
    { label: "Send", depth: 1, states: ["disabled"] },
  ]);
});
