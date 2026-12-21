// Outbound redacted webhooks for Discord, Slack, Feishu, DingTalk, and Generic JSON.
// Enforces HTTPS-only (or loopback HTTP for local testing) and scrubs all text via scrub + redactForSocial.
import path from 'node:path';
import https from 'node:https';
import { Readable } from 'node:stream';
import { scrub, redactForSocial } from './privacy.mjs';
import { ADAPTER_NAMES, CRIMES } from './catalog.mjs';
import { localize, normalizeUiLocale } from './i18n/index.mjs';
import { serverT } from './i18n/server.mjs';
import { WEBHOOK_FORMATS, clampSeverity, endpointLookup, validateWebhookUrl } from './webhook-policy.mjs';

export { WEBHOOK_FORMATS, endpointLookup, validateWebhookUrl, sanitizeWebhooks } from './webhook-policy.mjs';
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
