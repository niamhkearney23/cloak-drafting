// The program Claude Desktop starts for Cloak's local connector (feature 6).
//
// Claude Desktop runs it with Cloak's own program in Node mode, so no
// separate Node is needed:
//
//   command: <Cloak's program>   args: [<this file>]
//   env:     ELECTRON_RUN_AS_NODE=1, CLOAK_DATA_DIR=<Cloak's data folder>
//
// It reads requests on standard input and answers on standard output. It
// opens no port and makes no network connection. See connector.js.

import { serveStdio } from './connector.js';

const dataDir = process.env.CLOAK_DATA_DIR;
if (!dataDir) {
  process.stderr.write('cloak connector: CLOAK_DATA_DIR is not set. Connect Claude Desktop again from Cloak (Home, then Claude Desktop).\n');
  process.exit(2);
}
// Answers go to standard output and nothing else may: anything printed there by mistake would break the protocol.
console.log = (...a) => process.stderr.write(`${a.join(' ')}\n`);
console.info = console.log;
console.warn = console.log;
process.stdout.on('error', () => process.exit(0)); // Claude Desktop closed the pipe

await serveStdio({ dataDir });
process.exit(0);
