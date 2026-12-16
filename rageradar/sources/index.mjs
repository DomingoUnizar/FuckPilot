// Source registry. Each source exports:
//   collect(ctx) -> { items: RawItem[], cursor }   incremental: ctx.cursor is what the last run returned
//   enrich?(item, ctx) -> RawItem                  fetch the full text for items that passed the pre-filter
//   check(item, ctx) -> { alive, engagement? }     is the post still there (and how hot is it now)
// RawItem: { source, sourceId, url, title, text, community, lang, postedAt, engagement, links }
import * as hn from './hn.mjs';
import * as bluesky from './bluesky.mjs';
import * as discourse from './discourse.mjs';
import * as v2ex from './v2ex.mjs';
import * as mastodon from './mastodon.mjs';
import * as devto from './devto.mjs';
import * as github from './github.mjs';
import * as bilibili from './bilibili.mjs';
import * as reddit from './reddit.mjs';
import * as x from './x.mjs';
import * as youtube from './youtube.mjs';

export const ADAPTERS = {
  hn,
  bluesky,
  'cursor-forum': discourse.forSite('cursor-forum'),
  'openai-forum': discourse.forSite('openai-forum'),
  v2ex,
  mastodon,
  devto,
  github,
  bilibili,
  reddit,
  x,
  youtube,
};
