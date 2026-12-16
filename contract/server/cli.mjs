#!/usr/bin/env node
// Starts the reference ingest server.
//
//   node contract/server/cli.mjs [--port 8787] [--host 127.0.0.1] [--lenient]
//
// The first line on stdout is JSON: {"url":"http://127.0.0.1:8787"}.
// A test can start the server with --port 0 and read the URL from that line.
import { parseArgs } from "node:util";
import { createReferenceServer, TEST_KEYS } from "./server.mjs";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "8787" },
    host: { type: "string", default: "127.0.0.1" },
    lenient: { type: "boolean", default: false },
  },
});

const reference = createReferenceServer({ config: { strict: !values.lenient } });
const url = await reference.listen(Number(values.port), values.host);
process.stdout.write(`${JSON.stringify({ url, keys: TEST_KEYS })}\n`);

const stop = async () => {
  await reference.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
