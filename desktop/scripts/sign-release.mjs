// Signs a release's SHA256SUMS.txt with the key in FUCKPILOT_RELEASE_KEY (PEM). The key is never written anywhere.
//   node desktop/scripts/sign-release.mjs --check           is the key here, and is it the one the app trusts?
//   node desktop/scripts/sign-release.mjs SHA256SUMS.txt    writes SHA256SUMS.txt.sig
import crypto from 'node:crypto';
import fs from 'node:fs';
import { isReleaseSigned } from '../src/release-signature.mjs';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const file = process.argv[2];
const key = process.env.FUCKPILOT_RELEASE_KEY?.trim();
if (!file) fail('Usage: node desktop/scripts/sign-release.mjs (--check | SHA256SUMS.txt)');
if (!key) fail('FUCKPILOT_RELEASE_KEY is empty: this release cannot be signed.');

const check = file === '--check';
const sums = check ? Buffer.from('check') : fs.readFileSync(file);
let signature;
try {
  signature = crypto.sign(null, sums, key);
} catch {
  fail('FUCKPILOT_RELEASE_KEY is not a private key.');
}
if (!isReleaseSigned(sums, signature)) fail('FUCKPILOT_RELEASE_KEY is not the key the app trusts (desktop/src/release-signature.mjs).');
if (!check) fs.writeFileSync(`${file}.sig`, signature);
console.log(check ? 'The release key is the one the app trusts.' : `Signed ${file}`);
