// The scripts in this folder use real agents: their account's quota, the user's key, sometimes their windows. A plain
// `node --test` picks up every file under test/, so a script that the test runner started is one nobody asked for.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.resolve(process.argv[1] || '');
if (process.env.NODE_TEST_CONTEXT && path.dirname(script) === path.dirname(fileURLToPath(import.meta.url))) {
  console.log(`skipped, it uses real agents. To run it: node test/e2e/${path.basename(script)}`);
  process.exit(0);
}
