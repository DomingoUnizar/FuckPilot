// The release workflow signs SHA256SUMS.txt with one fixed key, and the updater installs only what that list vouches for.
// Changing this key cuts every installed copy off from updates: read docs/release-signing.md first.
import crypto from 'node:crypto';

export const RELEASE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAuC0c2tlrzfjtcwHXvOCsLmIsPE41ceXP6V9J4/qOBpE=
-----END PUBLIC KEY-----
`;

export function isReleaseSigned(sums, signature, publicKey = RELEASE_PUBLIC_KEY) {
  try {
    return crypto.verify(null, sums, publicKey, signature);
  } catch {
    return false;
  }
}
