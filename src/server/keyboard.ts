import { setTimeout as sleep } from "node:timers/promises";

import { shell } from "./devices";

/** An app that has not read the clipboard by then may not do it at all, or its device does not tell. */
const READ_MS = 2000;
const LOOK_MS = 20;

/**
 * Whether the device's keyboard leaves letters as they are typed. One for Chinese takes them for what is spoken so, and
 * waits until the person chooses. The device's own language stands in for a keyboard that does not tell its own.
 */
export const leavesLetters = async (serial: string): Promise<boolean> =>
  isEnglish(
    await shell(
      serial,
      'id=$(settings get secure selected_input_method_subtype); dumpsys input_method | grep -m1 -oE "mSubtypeId=$id mSubtypeLocale=[A-Za-z]+"; getprop persist.sys.locale; getprop ro.product.locale',
    ),
  );

/** The first of the lines that names a language decides. */
export const isEnglish = (said: string): boolean =>
  /^(?:mSubtypeId=\S+ mSubtypeLocale=)?([a-z]{2,3})(?![a-z])/im.exec(said)?.[1] === "en";

/** Until the app in front has read the clipboard, `at` or later: only then it may hold something else. */
export async function untilRead(serial: string, at: number): Promise<void> {
  while (performance.now() - at < READ_MS) {
    const said = await shell(
      serial,
      'cmd appops get $(dumpsys window displays | grep -oE "mCurrentFocus=Window[^/]+" | tail -1 | grep -oE "[^ ]+$") READ_CLIPBOARD; true',
    );
    if (agoIn(said) < performance.now() - at) return;
    await sleep(LOOK_MS);
  }
}

const MS: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000, ms: 1 };

/** How long ago in ms it was, from what `appops` says: `READ_CLIPBOARD: allow; time=+1m2s303ms ago`. */
export function agoIn(said: string): number {
  const time = /\btime=\+(\w+) ago/.exec(said)?.[1];
  if (time === undefined) return Infinity;
  return [...time.matchAll(/(\d+)(ms|[dhms])/g)].reduce((sum, [, count, unit]) => sum + Number(count) * MS[unit!]!, 0);
}
