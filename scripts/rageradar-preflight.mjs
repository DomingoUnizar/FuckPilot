#!/usr/bin/env node
// Read-only credential preflight for adapters that need an API key/OAuth client.
// Usage: node scripts/rageradar-preflight.mjs reddit|youtube
// It performs one small live request through the real adapter and prints only a non-sensitive summary.
import { request } from '../rageradar/http.mjs';
import * as reddit from '../rageradar/sources/reddit.mjs';
import * as youtube from '../rageradar/sources/youtube.mjs';

const source = process.argv[2];
const adapters = { reddit, youtube };
const adapter = adapters[source];
if (!adapter) {
  console.error('Usage: node scripts/rageradar-preflight.mjs reddit|youtube');
  process.exit(2);
}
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