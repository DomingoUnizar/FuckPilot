#!/usr/bin/env node
// Read-only credential preflight for adapters that need an API key/OAuth client.
// Usage:
//   node scripts/rageradar-preflight.mjs reddit|youtube
//   node scripts/rageradar-preflight.mjs x <https://x.com/user/status/123>
// It performs one small live request through the real adapter and prints only a non-sensitive summary.
import { request } from '../rageradar/http.mjs';
import * as reddit from '../rageradar/sources/reddit.mjs';
import * as x from '../rageradar/sources/x.mjs';
import * as youtube from '../rageradar/sources/youtube.mjs';

const source = process.argv[2];
const adapters = { reddit, youtube };
if (!adapters[source] && source !== 'x') {
  console.error('Usage: node scripts/rageradar-preflight.mjs reddit|youtube|x <status-url>');
  process.exit(2);
}

if (source === 'x') {
  const url = process.argv[3] || '';
  const id = url.match(/^https:\/\/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/i)?.[1];
  if (!id) {
    console.error('Usage: node scripts/rageradar-preflight.mjs x <https://x.com/user/status/123>');
    process.exit(2);
  }
  try {
    const result = await x.check({ source: 'x', sourceId: id, url }, { request });
    console.log(JSON.stringify({
      ok: result?.alive === true,
      source,
      credential: process.env.X_BEARER_TOKEN ? 'X_BEARER_TOKEN' : 'public-embed',
      sample: result?.alive ? {
        url: result.url,
        postedAt: result.postedAt,
        hasAuthor: Boolean(result.author),
        hasText: Boolean(result.text),
      } : null,
    }));
    if (result?.alive !== true) process.exit(1);
  } catch (error) {
    console.error(`x preflight failed: ${String(error.message || error).slice(0, 200)}`);
    process.exit(1);
  }
} else {
  const adapter = adapters[source];
  const missing = source === 'reddit'
    ? ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET'].filter((key) => !process.env[key])
    : ['YOUTUBE_API_KEY'].filter((key) => !process.env[key]);
  if (missing.length) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }

  const now = Date.now();
  const until = new Date(now).toISOString();
  const since = new Date(now - 7 * 86400000).toISOString();
  try {
    const result = await adapter.collect({
      backfill: { since, until },
      queries: { en: ['claude code deleted'], zh: [] },
      maxAgeDays: 9,
      perSource: 1,
      cursor: null,
      request,
      extraTags: [],
    });
    const first = result.items?.[0];
    console.log(JSON.stringify({
      ok: true,
      source,
      collected: result.items?.length || 0,
      sample: first ? { url: first.url, postedAt: first.postedAt, hasAuthor: Boolean(first.author), hasText: Boolean(first.text) } : null,
    }));
  } catch (error) {
    console.error(`${source} preflight failed: ${String(error.message || error).slice(0, 200)}`);
    process.exit(1);
  }
}