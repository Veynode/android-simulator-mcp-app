import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { Agent } from "./server/agent";
import { Screens } from "./server/screens";
import { androidServer } from "./server/tools";

/** The page, in the package: see scripts/build.ts. */
declare const PAGE: string | undefined;

const page = async () => (typeof PAGE === "string" ? PAGE : (await import("./page/build")).buildPage());

const screens = new Screens();
const agent = new Agent();
serveStdio(() => androidServer({ screens, agent, page }));

// An error that nobody caught is about one page or one device, and does not end all the others.
for (const event of ["uncaughtException", "unhandledRejection"]) process.on(event, (error) => console.error(error));

let ending: Promise<void> | undefined;
const end = () => void (ending ??= Promise.all([screens.close(), agent.close()]).then(() => process.exit(0)));
// Its client is gone, and it with it.
process.stdin.on("end", end);
process.on("SIGTERM", end);
process.on("SIGINT", end);
