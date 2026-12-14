// Daily and weekly rage reports, the Hall of Shame, and social-media copy candidates.
// Template-based (no model calls): the titles and summaries were already written during analysis.
import { BRAND, CATEGORIES, AGENTS } from './config.mjs';
import { isoDay, isoWeek } from './util.mjs';

const LANGS = ['zh', 'en', 'es'];
const rank = (votes) => (item) => (item.score?.total || 0) + 4 * Math.log2(1 + (votes[item.id] || 0));
const sharePath = (lang, id) => `${BRAND.site}${lang === 'en' ? '' : `/${lang}`}/rage/e/${id}`;

function countBy(items, key) {
  const out = {};
  for (const item of items) out[item[key]] = (out[item[key]] || 0) + 1;
  return out;
}

export function dailyReport(items, votes, day = isoDay()) {
  const list = items.filter((item) => isoDay(item.publishedAt) === day);
  const top = [...list].sort((a, b) => rank(votes)(b) - rank(votes)(a)).slice(0, 5).map((item) => item.id);
  return { id: day, kind: 'daily', count: list.length, top, categories: countBy(list, 'category'), agents: countBy(list, 'agent') };
}

export function weeklyReport(items, votes, week = isoWeek()) {
  const list = items.filter((item) => isoWeek(new Date(item.publishedAt)) === week);
  const sorted = [...list].sort((a, b) => rank(votes)(b) - rank(votes)(a));
  const shame = [...list].sort((a, b) => (votes[b.id] || 0) - (votes[a.id] || 0) || (b.score?.total || 0) - (a.score?.total || 0)).slice(0, 3).map((item) => item.id);
  return { id: week, kind: 'weekly', count: list.length, top: sorted.slice(0, 10).map((item) => item.id), hallOfShame: shame, categories: countBy(list, 'category'), agents: countBy(list, 'agent') };
}

const HASHTAGS = { zh: '#AI编程 #破防', en: '#AIcoding #vibecoding', es: '#IA #programación' };
const INTRO = {
  zh: (n) => `本周 AI 编程破防报告：${n} 起真实翻车，前三名如下👇`,
  en: (n) => `This week's AI coding Rage Report: ${n} real fails. Top 3 👇`,
  es: (n) => `Informe semanal de rabia con IA: ${n} fallos reales. El top 3 👇`,
};

/** One ready-to-post text per language for a single event (≤ 280 characters before the link). */
export function eventPost(item, lang) {
  const cat = CATEGORIES[item.category] || CATEGORIES.other;
  const agent = AGENTS[item.agent]?.name || item.agentName || 'AI';
  const head = `${cat.emoji} ${agent} · ${cat[lang]}`;
  const body = `${item.title[lang]}\n${item.summary[lang]}`.slice(0, 230);
  return `${head}\n${body}\n${sharePath(lang, item.id)}\n${HASHTAGS[lang]}`;
}

export function weeklyPosts(report, byId) {
  const out = {};
  for (const lang of LANGS) {
    const lines = report.hallOfShame.map((id, i) => byId.get(id)).filter(Boolean).map((item, i) => `${['🥇', '🥈', '🥉'][i]} ${item.title[lang]}`);
    out[lang] = `${INTRO[lang](report.count)}\n${lines.join('\n')}\n${BRAND.site}${lang === 'en' ? '' : `/${lang}`}/rage/#report\n${HASHTAGS[lang]}`;
  }
  return out;
}
