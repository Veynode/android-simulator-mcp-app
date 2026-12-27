import { expect, test } from "bun:test";

import { Latest } from "./latest";

function setup() {
  const done: string[] = [];
  const waiting: ReturnType<typeof Promise.withResolvers<void>>[] = [];
  const latest = new Latest<string>(async (value, isWanted) => {
    done.push(value);
    const one = Promise.withResolvers<void>();
    waiting.push(one);
    await one.promise;
    if (!isWanted()) done.push(`${value} is late`);
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return { done, waiting, latest, settle };
}

test("does one after the other, and leaves out those between", async () => {
  const { done, waiting, latest, settle } = setup();
  const all = latest.do("a");
  await settle();
  void latest.do("b");
  void latest.do("c");
  await settle();
  expect(done).toEqual(["a"]);
  waiting[0]!.resolve();
  await settle();
  expect(done).toEqual(["a", "a is late", "c"]);
  waiting[1]!.resolve();
  await all;
  void latest.do("d");
  await settle();
  expect(done.at(-1)).toBe("d");
});

test("says that the last failed, and not that one before it did", async () => {
  const { done, waiting, latest, settle } = setup();
  const all = latest.do("a");
  await settle();
  void latest.do("b");
  waiting[0]!.reject(new Error("a"));
  await settle();
  expect(done).toEqual(["a", "b"]);
  waiting[1]!.reject(new Error("b"));
  await expect(all).rejects.toThrow("b");
});

test("ends with the one that is being done", async () => {
  const { done, waiting, latest, settle } = setup();
  void latest.do("a");
  await settle();
  void latest.do("b");
  const end = latest.stop();
  waiting[0]!.resolve();
  await end;
  await settle();
  expect(done).toEqual(["a", "a is late"]);
});
