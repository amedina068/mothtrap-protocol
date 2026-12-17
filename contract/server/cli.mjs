#!/usr/bin/env node
// Starts the reference ingest server.
//
//   node contract/server/cli.mjs [--port 8787] [--host 127.0.0.1] [--lenient]
//                                [--allow-remote]
//
// The first line on stdout is JSON: {"url":"http://127.0.0.1:8787"}.
// A test can start the server with --port 0 and read the URL from that line.
//
// The server has a control API with no authentication. Thus it listens only
// on a loopback address, unless --allow-remote is set.
import { parseArgs } from "node:util";
import { createReferenceServer, TEST_KEYS } from "./server.mjs";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "8787" },
    host: { type: "string", default: "127.0.0.1" },
    lenient: { type: "boolean", default: false },
    "allow-remote": { type: "boolean", default: false },
  },
});

const loopback = /^(localhost|127(?:\.\d{1,3}){3}|::1|\[::1\])$/i;
if (!loopback.test(values.host) && !values["allow-remote"]) {
  process.stderr.write(
    `The host ${values.host} is not a loopback address. The control API has no authentication. ` +
      "To listen on this host on a closed network, add --allow-remote.\n",
  );
  process.exit(2);
}

const reference = createReferenceServer({
  config: { strict: !values.lenient },
  allowRemote: values["allow-remote"],
});
const url = await reference.listen(Number(values.port), values.host);
process.stdout.write(`${JSON.stringify({ url, keys: TEST_KEYS })}\n`);

const stop = async () => {
  await reference.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
