// Pure webhook URL policy and sanitization shared by config and delivery.
import { lookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { newId } from './util.mjs';

export const WEBHOOK_FORMATS = ['generic', 'discord', 'slack', 'feishu', 'dingtalk'];

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const BLOCKED_HOSTS = new Set(['metadata.google.internal', 'metadata', 'localhost.localdomain']);

// Compare parsed addresses, including IPv4-mapped IPv6, against the same network
// ranges for URL literals and socket lookup results. Only explicit local endpoints
// can use loopback. A remote hostname resolving to loopback is never local.
const restricted = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3],
]) restricted.addSubnet(network, bits, 'ipv4');
// ::/96 covers unspecified, loopback and deprecated compatible addresses.
// Mapped addresses (::ffff:0:0/96) are checked against the IPv4 ranges above.
for (const [network, bits] of [
  ['::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) restricted.addSubnet(network, bits, 'ipv6');

const localV6 = new BlockList();
localV6.addAddress('::1', 'ipv6');

function allowedAddress(address, local, family) {
  if (typeof address !== 'string' || address.includes('%')) return false;
  const version = isIP(address);
  if (!version || (family !== undefined && family !== version)) return false;
  if (local) return version === 4 ? address === '127.0.0.1' : localV6.check(address, 'ipv6');
  return !restricted.check(address, version === 4 ? 'ipv4' : 'ipv6');
}

export function validateWebhookUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return { ok: false, error: 'Webhook URL is required' };
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: 'Invalid webhook URL' };
  }
  if (u.username || u.password) {
    return { ok: false, error: 'Webhook URL must not contain embedded credentials' };
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.internal')) {
    return { ok: false, error: 'Webhook host is not allowed' };
  }
  const address = host.startsWith('[') ? host.slice(1, -1) : host;
  if (isIP(address) && !allowedAddress(address, LOOPBACK_HOSTS.has(host))) {
    return { ok: false, error: 'Private, link-local, or metadata webhook host is not allowed' };
  }
  if (u.protocol === 'https:') {
    return { ok: true, url: u.toString() };
  }
  if (u.protocol === 'http:') {
    if (LOOPBACK_HOSTS.has(u.hostname)) return { ok: true, url: u.toString() };
    return { ok: false, error: 'Only https:// or loopback http://127.0.0.1 / http://localhost webhooks are allowed' };
  }
  return { ok: false, error: `Unsupported webhook protocol: ${u.protocol}` };
}

// Validate the address used by the socket, not a separate DNS preflight that can race it.
export function endpointLookup(host, options, callback, resolve = lookup) {
  resolve(host, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const local = host === 'localhost';
    if (!Array.isArray(addresses) || !addresses.length ||
        addresses.some((entry) => !allowedAddress(entry?.address, local, entry?.family))) {
      return callback(new Error('Disallowed endpoint address'));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

export function clampSeverity(v, fallback = 2) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(5, Math.max(1, n));
}

export function sanitizeWebhooks(list, { strict = false } = {}) {
  if (!Array.isArray(list)) {
    if (strict && list !== undefined) throw new Error('webhooks must be an array');
    return [];
  }
  const out = [];
  for (const item of list.slice(0, 20)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      if (strict) throw new Error('Each webhook must be an object');
      continue;
    }
    const check = validateWebhookUrl(item.url);
    if (!check.ok) {
      if (strict) throw new Error(check.error);
      continue;
    }
    const format = WEBHOOK_FORMATS.includes(item.format) ? item.format : 'generic';
    let hostLabel = '';
    try { hostLabel = new URL(check.url).hostname; } catch {}
    const name = String(item.name || '').trim().slice(0, 60) || hostLabel || format;
    const rawId = typeof item.id === 'string' ? item.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
    out.push({
      id: rawId || newId('wh'),
      name,
      url: check.url,
      format,
      enabled: item.enabled !== false,
      minSeverity: clampSeverity(item.minSeverity, 2),
    });
  }
  return out;
}
