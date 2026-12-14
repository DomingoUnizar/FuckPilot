// Community tab: ways to contribute, starter tasks, roadmap, contributors and the
// open-source/commercial statement. Content comes from community-data.js, which the
// website, CLI and repository docs share. Links open in the system browser (desktop) or a
// new tab; persona and moment tiles jump to the in-app features instead.
import {
  COPY, CONTRIBUTORS, KINDS, LINKS, PRIMARY_WAYS, ROADMAP, WAYS,
  docUrl, iconSvg, pickLang, siteCommunityUrl, text, wayHref,
} from './community-data.js';

const IN_APP_TARGET = {
  persona: { tab: 'voice', selector: '#workshop-card' },
  moments: { tab: 'moments', selector: '#share-card' },
};

let renderedLang = null;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function ext(href, label, cls = '') {
  return `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function tile(way, lang) {
  const inner = `<span class="community-tile-icon">${iconSvg(way.id, 22)}</span><strong>${esc(text(way.title, lang))}</strong><span>${esc(text(way.tagline, lang))}</span>`;
  if (way.id === 'contributors') {
    return `<button type="button" class="community-tile" data-community-jump="contributors">${inner}</button>`;
  }
  if (IN_APP_TARGET[way.id]) {
    return `<button type="button" class="community-tile" data-community-way="${way.id}">${inner}</button>`;
  }
  return `<a class="community-tile" href="${esc(wayHref(way, lang))}" target="_blank" rel="noopener noreferrer" data-community-link="${way.id}">${inner}</a>`;
}

function guide(way, lang) {
  const steps = text(way.steps, lang);
  const list = Array.isArray(steps) && steps.length ? `<ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '';
  const badge = `<span class="community-chip${way.noCode ? ' is-nocode' : ''}">${esc(text(way.noCode ? COPY.noCode : COPY.code, lang))}</span>`;
  const actions = [];
  if (IN_APP_TARGET[way.id]) actions.push(`<button type="button" class="btn small ghost" data-community-way="${way.id}">${esc(text(COPY.openInApp, lang))}</button>`);
  if (way.href) actions.push(ext(wayHref(way, lang), `${esc(text(way.title, lang))} ↗`, 'btn small'));
  return `<details class="community-guide" data-community-guide="${way.id}">
    <summary><span class="community-guide-icon">${iconSvg(way.id, 18)}</span><span class="community-guide-title">${esc(text(way.title, lang))}</span>${badge}</summary>
    <p>${esc(text(way.body, lang))}</p>${list}
    <div class="community-actions">${actions.join('')}</div>
  </details>`;
}

function build(lang) {
  const hub = `
    <div class="card-head">
      <h2 id="community-title">${esc(text(COPY.heading, lang))}</h2>
      <span class="community-kicker">${esc(text(COPY.kicker, lang))}</span>
    </div>
    <p class="sub">${esc(text(COPY.lede, lang))}</p>
    <div class="community-grid">${PRIMARY_WAYS.map((way) => tile(way, lang)).join('')}</div>
    <div class="community-links">
      ${ext(LINKS.repo, `${iconSvg('github', 20)}<strong>GitHub</strong><span class="community-arrow" aria-hidden="true">↗</span>`, 'community-row')}
      ${ext(LINKS.discussions, `${iconSvg('discuss', 20)}<strong>${esc(text(COPY.discussions, lang))}</strong><small>${esc(text(COPY.discussionsBody, lang))}</small><span class="community-arrow" aria-hidden="true">↗</span>`, 'community-row')}
    </div>`;

  const guides = `
    <div class="card-head"><h2 id="community-guides-title">${esc(text(COPY.moreWays, lang))}</h2>${ext(docUrl('contributing', lang), `${esc(text(COPY.guide, lang))} ↗`, 'link-btn')}</div>
    <p class="sub">${esc(text(COPY.safety, lang))}</p>
    <div class="community-guides">${WAYS.filter((w) => w.id !== 'contributors').map((way) => guide(way, lang)).join('')}</div>
    <h3 class="community-subhead">${esc(text(COPY.starterTitle, lang))}</h3>
    <p class="fine">${esc(text(COPY.starterBody, lang))}</p>
    <div class="community-actions">
      ${ext(LINKS.goodFirstIssues, `${esc(text(COPY.starterGood, lang))} ↗`, 'btn small')}
      ${ext(LINKS.noCodeIssues, `${esc(text(COPY.starterNoCode, lang))} ↗`, 'btn small ghost')}
      ${ext(LINKS.helpWanted, `${esc(text(COPY.starterHelp, lang))} ↗`, 'btn small ghost')}
    </div>`;

  const roadmap = ROADMAP.map((stage) => `<section class="community-stage" data-stage="${stage.id}"><h3>${esc(text(stage.title, lang))}</h3><ul>${stage.items.map((item) => `<li><strong>${esc(text(item.title, lang))}</strong><span>${esc(text(item.body, lang))}</span></li>`).join('')}</ul></section>`).join('');
  const people = CONTRIBUTORS.map((p) => ext(`https://github.com/${p.login}`, `<span class="community-avatar" aria-hidden="true">${esc(p.login.slice(0, 1).toUpperCase())}</span><span>@${esc(p.login)}</span><small>${p.kinds.map((k) => `<span title="${esc(text(KINDS[k]?.title, lang))}">${KINDS[k]?.emoji || ''}</span>`).join('')}</small>`, 'community-person')).join('');
  const project = `
    <div class="card-head"><h2 id="community-roadmap-title">${esc(text(COPY.roadmapTitle, lang))}</h2>${ext(docUrl('roadmap', lang), `${esc(text(COPY.roadmapFull, lang))} ↗`, 'link-btn')}</div>
    <p class="sub">${esc(text(COPY.roadmapBody, lang))}</p>
    <div class="community-roadmap">${roadmap}</div>
    <hr>
    <div class="card-head" id="community-contributors"><h3 class="community-subhead">${esc(text(COPY.contributorsTitle, lang))}</h3>${ext(siteCommunityUrl(lang, 'contributors'), `${esc(text(COPY.contributorsAll, lang))} ↗`, 'link-btn')}</div>
    <p class="fine">${esc(text(COPY.contributorsBody, lang))}</p>
    <div class="community-people">${people}${ext(LINKS.goodFirstIssues, `<span class="community-avatar is-empty" aria-hidden="true">+</span><span>${esc(text(COPY.contributorsJoin, lang))}</span>`, 'community-person is-join')}</div>
    <hr>
    <h3 class="community-subhead">${esc(text(COPY.openTitle, lang))}</h3>
    <ul class="community-points">${text(COPY.openPoints, lang).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    <div class="community-actions">
      ${ext(docUrl('openSource', lang), `${esc(text(COPY.openMore, lang))} ↗`, 'btn small ghost')}
      ${ext(siteCommunityUrl(lang), `${esc(text(COPY.website, lang))} ↗`, 'btn small ghost')}
      ${ext(docUrl('conduct', lang), `${esc(text(COPY.conduct, lang))} ↗`, 'btn small ghost')}
    </div>`;
  return { hub, guides, project };
}

export function renderCommunity(ctx) {
  const { store, $ } = ctx;
  const hub = $('#community-card');
  if (!hub) return;
  const lang = pickLang(store.lang);
  if (renderedLang === lang) return;
  renderedLang = lang;
  const html = build(lang);
  hub.innerHTML = html.hub;
  $('#community-guides-card').innerHTML = html.guides;
  $('#community-project-card').innerHTML = html.project;
}

export function bindCommunity(ctx) {
  const { $, navigateTo } = ctx;
  const root = $('#main');
  root?.addEventListener('click', (event) => {
    const wayBtn = event.target.closest('[data-community-way]');
    if (wayBtn) {
      const target = IN_APP_TARGET[wayBtn.dataset.communityWay];
      if (target) navigateTo(target.tab, target.selector);
      return;
    }
    const jump = event.target.closest('[data-community-jump]');
    if (jump) {
      const el = $('#community-contributors');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}
