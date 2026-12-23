// The reference client on the app path (PROTOCOL.md, section 7). It tries one
// time, and its processes share the outage pause.
import { fileURLToPath } from "node:url";
import { FileStore, OutageClient, outageScenarios, runScript } from "../reference-client/outage.mjs";

const self = fileURLToPath(import.meta.url);

if (process.argv[2] === "--child") {
  const [folder, text] = process.argv.slice(3);
  const client = new OutageClient({ appPath: true, store: new FileStore(folder) });
  client.capture(text);
  await client.flush();
} else {
  const scenarios = outageScenarios(
    (options) => new OutageClient({ ...options, appPath: true }),
    (folder, text) => runScript([self, "--child", folder, text]),
  );
  console.log(JSON.stringify({ ok: true, ...(await scenarios[process.argv[2]]()) }));
}
