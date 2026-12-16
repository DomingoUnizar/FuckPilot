// Outbound redacted webhooks for Discord, Slack, Feishu, DingTalk, and Generic JSON.
// Enforces HTTPS-only (or loopback HTTP for local testing) and scrubs all text via scrub + redactForSocial.
import path from 'node:path';
import https from 'node:https';
import { lookup } from 'node:dns';
import { Readable } from 'node:stream';
import { scrub } from './privacy.mjs';
import { redactForSocial } from './share.mjs';
import { ADAPTER_NAMES, CRIMES } from './catalog.mjs';
import { localize, normalizeUiLocale } from './i18n/index.mjs';
import { serverT } from './i18n/server.mjs';
import { newId } from './util.mjs';

export const WEBHOOK_FORMATS = ['generic', 'discord', 'slack', 'feishu', 'dingtalk'];

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const BLOCKED_HOSTS = new Set(['0.0.0.0', '169.254.169.254', 'metadata.google.internal', 'metadata', 'localhost.localdomain', '::', '[::]']);

function isPrivateIpv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return false;
  if (a === 127 && b === 0 && c === 0 && d === 1) return false;
  if (a === 127 || a === 0 || a === 10) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isDisallowedIpHost(rawHost) {
  const bare = (rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost).split('%')[0].toLowerCase();
  if (!bare) return true;
  if (BLOCKED_HOSTS.has(rawHost) || BLOCKED_HOSTS.has(bare)) return true;
  if (bare === 'localhost' || bare === '127.0.0.1' || bare === '::1') return false;
  if (isPrivateIpv4(bare)) return true;
  const v4Hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(bare);
  if (v4Hex) {
    const hi = Number.parseInt(v4Hex[1], 16);
    const lo = Number.parseInt(v4Hex[2], 16);
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return ipv4 === '127.0.0.1' || isPrivateIpv4(ipv4);
  }
  const v4Dot = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(bare);
  if (v4Dot) return v4Dot[1] === '127.0.0.1' || isPrivateIpv4(v4Dot[1]);
  if (/^0{0,4}(?::0{0,4})+$/.test(bare) || bare === '::') return true;
  if (/^fe[89ab][0-9a-f]:/i.test(bare) || /^f[cd][0-9a-f]{2}:/i.test(bare)) return true;
  return false;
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
  if (isDisallowedIpHost(host)) {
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
    if (!addresses.length || addresses.some(({ address }) => local
      ? !LOOPBACK_HOSTS.has(address)
      : LOOPBACK_HOSTS.has(address) || isDisallowedIpHost(address))) {
      return callback(new Error('Disallowed endpoint address'));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function postHttps(url, { headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', headers, signal, lookup: endpointLookup, agent: false }, (res) => {
      const empty = [204, 205, 304].includes(res.statusCode);
      if (empty) res.resume();
      try {
        resolve(new Response(empty ? null : Readable.toWeb(res), { status: res.statusCode, headers: res.headers }));
      } catch {
        res.destroy();
        reject(new Error('Invalid endpoint response'));
      }
    });
    req.on('error', reject);
    req.end(body);
  });
}

export async function postEndpoint(fetchImpl, endpoint, options) {
  let url = new URL(endpoint);
  for (let hop = 0; hop <= 3; hop++) {
    const check = validateWebhookUrl(url.href);
    if (!check.ok) throw new Error(check.error);
    // Only explicit loopback is allowed over HTTP. Avoid resolving localhost via external DNS.
    if (url.protocol === 'http:' && url.hostname === 'localhost' && fetchImpl === globalThis.fetch) url.hostname = '127.0.0.1';
    const response = fetchImpl === globalThis.fetch && url.protocol === 'https:'
      ? await postHttps(url, options)
      : await fetchImpl(url.href, { ...options, redirect: 'manual' });
    if (response.status == null || response.status < 300 || response.status >= 400) return response;
    const location = response.headers?.get('location');
    await response.body?.cancel?.();
    if (!location || ![307, 308].includes(response.status)) throw new Error('Unsupported POST redirect');
    let next;
    try { next = new URL(location, url); } catch { throw new Error('Invalid endpoint redirect'); }
    if (!validateWebhookUrl(next.href).ok || next.origin !== url.origin) throw new Error('Disallowed endpoint redirect');
    url = next;
  }
  throw new Error('Too many endpoint redirects');
}

function clampSeverity(v, fallback = 2) {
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

function scrubField(text, project = '') {
  return redactForSocial(scrub(String(text ?? '')), { project }).text.trim();
}

export function formatWebhookPayload(webhook, record = {}, { locale = null } = {}) {
  const loc = normalizeUiLocale(locale || record.locale || record.lang) || 'en';
  const t = serverT(loc);
  const project = record.cwd ? path.basename(String(record.cwd).replace(/[\\/]+$/, '')) : '';
  const agentName = scrubField(record.agentName || ADAPTER_NAMES[record.adapter] || record.adapter || 'AI', project) || 'AI';
  const agentQuote = scrubField(record.claim || record.evidence || record.summary || '', project);
  const roast = scrubField(record.roast || record.message || '', project);
  const whyMad = scrubField(record.whyMad || '', project);
  const severity = clampSeverity(record.severity, 3);
  const crimes = Array.isArray(record.crimes) ? record.crimes.map((c) => localize(CRIMES[c], loc) || String(c)) : [];
  const format = WEBHOOK_FORMATS.includes(webhook?.format) ? webhook.format : 'generic';
  const title = `🔥 FuckPilot · ${agentName} (${severity}/5)`;

  if (format === 'discord') {
    const fields = [];
    if (crimes.length) fields.push({ name: t('webhookFieldCrimes'), value: crimes.join(' · '), inline: true });
    if (agentQuote) fields.push({ name: t('webhookFieldAiQuote'), value: agentQuote.slice(0, 1000) });
    if (whyMad) fields.push({ name: t('webhookFieldWhyMad'), value: whyMad.slice(0, 1000) });
    return {
      username: 'FuckPilot',
      content: `${title}\n${roast}`,
      embeds: [
        {
          title,
          description: roast.slice(0, 2000),
          color: 0xe5484d,
          fields,
          footer: { text: t('webhookFooter') },
        },
      ],
    };
  }

  if (format === 'slack') {
    const lines = [
      `*${title}*`,
      crimes.length ? `*${t('webhookFieldCrimes')}:* ${crimes.join(' · ')}` : '',
      agentQuote ? `*AI:* > ${agentQuote}` : '',
      `*FuckPilot:* ${roast}`,
      whyMad ? `_${t('webhookFieldWhyMad')}: ${whyMad}_` : '',
    ].filter(Boolean);
    return {
      text: lines.join('\n'),
      blocks: [
        {
          type: 'section',
          text: { type: 'mrkdwn', text: lines.join('\n').slice(0, 2900) },
        },
      ],
    };
  }

  if (format === 'feishu') {
    const mdLines = [
      crimes.length ? `**${t('webhookFieldCrimes')}：** ${crimes.join(' · ')}` : '',
      agentQuote ? `**${t('webhookFieldAiQuote')}：** ${agentQuote}` : '',
      `**FuckPilot：** ${roast}`,
      whyMad ? `**${t('webhookFieldWhyMad')}：** ${whyMad}` : '',
    ].filter(Boolean);
    return {
      msg_type: 'interactive',
      card: {
        header: {
          template: 'red',
          title: { tag: 'plain_text', content: title },
        },
        elements: [
          {
            tag: 'markdown',
            content: mdLines.join('\n'),
          },
        ],
      },
    };
  }

  if (format === 'dingtalk') {
    const mdLines = [
      `### ${title}`,
      crimes.length ? `- **${t('webhookFieldCrimes')}**：${crimes.join(' · ')}` : '',
      agentQuote ? `- **${t('webhookFieldAiQuote')}**：${agentQuote}` : '',
      `- **FuckPilot**：${roast}`,
      whyMad ? `- **${t('webhookFieldWhyMad')}**：${whyMad}` : '',
    ].filter(Boolean);
    return {
      msgtype: 'markdown',
      markdown: {
        title,
        text: mdLines.join('\n'),
      },
    };
  }

  return {
    event: 'fuckpilot.roast',
    version: 1,
    ts: record.ts || Date.now(),
    severity,
    crimes: Array.isArray(record.crimes) ? record.crimes : [],
    agentName,
    agentQuote,
    roast,
    whyMad,
  };
}

export async function sendWebhook(webhook, record, { fetchImpl = fetch, timeoutMs = 5000, locale = null } = {}) {
  const check = validateWebhookUrl(webhook?.url);
  const id = webhook?.id || '';
  const name = webhook?.name || '';
  const format = WEBHOOK_FORMATS.includes(webhook?.format) ? webhook.format : 'generic';
  if (!check.ok) {
    return { ok: false, status: 0, error: check.error, id, name, format };
  }
  const payload = formatWebhookPayload({ ...webhook, format }, record, { locale });
  try {
    const res = await postEndpoint(fetchImpl, check.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel?.();
    return {
      ok: res.ok,
      status: res.status,
      error: res.ok ? '' : `HTTP ${res.status}`,
      id,
      name,
      format,
      payload,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: String(err?.message || 'network_error').slice(0, 200),
      id,
      name,
      format,
      payload,
    };
  }
}

export async function dispatchWebhooks(record, { config = {}, fetchImpl = fetch, timeoutMs = 5000, locale = null } = {}) {
  if (!record || record.source === 'preview' || record.verdict !== 'roast') return [];
  const hooks = Array.isArray(config?.webhooks) ? config.webhooks : [];
  if (!hooks.length) return [];
  const sev = Number(record.severity) || 0;
  const targets = hooks.filter((w) => w && w.enabled !== false && sev >= clampSeverity(w.minSeverity, 2));
  if (!targets.length) return [];
  const settled = await Promise.allSettled(targets.map((w) => sendWebhook(w, record, { fetchImpl, timeoutMs, locale })));
  return settled.map((r) => (r.status === 'fulfilled' ? r.value : { ok: false, status: 0, error: String(r.reason) }));
}
