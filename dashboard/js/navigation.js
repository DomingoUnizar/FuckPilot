import { isConnected } from './agents.js';

// The first nine destinations retain existing hashes and number shortcuts.
export const SHORTCUTS = ['overview', 'voice', 'moments', 'companion', 'ecosystem', 'community', 'meta', 'notes', 'all'];
const groups = {
  activity: ['activity', 'notes', 'moments', 'report', 'ranking', 'dossier', 'meta'],
  voice: ['voice', 'workshop', 'personal', 'speech', 'companion'],
};
const settings = [
  ['navSupervision', ['model', 'agents', 'pauses', 'anger', 'stubborn']],
  ['navAccount', ['limits', 'data', 'preferences', 'integrations']],
  ['navSupport', ['health', 'desktop', 'feedback', 'community']],
];
const pages = {
  overview: ['navHome', 'activity'],
  activity: ['navLog', 'history'],
  notes: ['tabNotes', 'document'],
  moments: ['navMoments', 'receipt'],
  report: ['navReport', 'activity'],
  ranking: ['navRank', 'bolt'],
  dossier: ['navDossier', 'folder'],
  meta: ['navAudit', 'shield'],
  voice: ['navStyles', 'speaker'],
  workshop: ['navWorkshop', 'workshop'],
  personal: ['navPersonal', 'mic'],
  speech: ['navSpeech', 'volume'],
  companion: ['navPet', 'pet'],
  ecosystem: ['navSettings', 'settings'],
  agents: ['navAgents', 'monitor'],
  pauses: ['navPauses', 'pause'],
  anger: ['navAnger', 'flame'],
  stubborn: ['navStubborn', 'retry'],
  model: ['navModel', 'local-model'],
  limits: ['navLimits', 'budget'],
  data: ['navData', 'archive'],
  preferences: ['navPreferences', 'settings'],
  integrations: ['navIntegrations', 'webhook'],
  health: ['navHealth', 'activity'],
  desktop: ['navDesktop', 'monitor'],
  feedback: ['navFeedback', 'reply'],
  community: ['tabCommunity', 'github'],
  all: ['navAll', 'archive'],
};

export function destination(tab, desktop) {
  if (tab === 'guide') return 'agents';
  if (!Object.hasOwn(pages, tab)) return 'overview';
  if (!desktop && tab === 'desktop') return 'ecosystem';
  return tab;
}

function parent(tab) {
  if (['overview', 'all'].includes(tab)) return 'overview';
  return Object.keys(groups).find(key => groups[key].includes(tab)) || 'ecosystem';
}

function renderIndex(ctx, full) {
  const { $, DESKTOP, i18n: { t, esc } } = ctx;
  const host = $(full ? '#all-index' : '#settings-index');
  // Keep the search query and keyboard focus across state/notes refreshes.
  if (host.dataset.locale === ctx.store.lang) return;
  host.dataset.locale = ctx.store.lang;
  const list = full ? [['navActivity', groups.activity], ['navVoice', groups.voice], ...settings] : settings;
  const title = full ? 'navAll' : 'navSettings';
  host.innerHTML = `<div class="directory-head"><h1>${esc(t(title))}</h1>
    ${full ? `<input type="search" id="find-feature" autocomplete="off" placeholder="${esc(t('navSearch'))}" aria-label="${esc(t('navSearch'))}">` : ''}
    </div>` + list.map(([heading, items]) => {
    const rows = items.filter(tab => tab === destination(tab, DESKTOP)).map(tab => {
      const [label, icon] = pages[tab];
      const key = SHORTCUTS.indexOf(tab) + 1;
      return `<button type="button" class="directory-link" data-go="${tab}">
        <svg class="ic" aria-hidden="true"><use href="art/menu.svg#${icon}"/></svg>
        <span>${esc(t(label))}</span>
        ${full && key ? `<kbd>${key}</kbd>` : '<small></small>'}
        <i class="chevron" aria-hidden="true"></i>
      </button>`;
    }).join('');
    return `<div class="directory-group"><h2>${esc(t(heading))}</h2><div class="directory-rows">${rows}</div></div>`;
  }).join('');
  if (!full) return;
  const input = $('#find-feature');
  const none = document.createElement('p');
  none.role = 'status';
  none.hidden = true;
  none.textContent = t('navNotFound');
  host.append(none);
  // Search translated feature names, never the contents of notes, logs or credentials.
  const aliases = {
    model: ['providerLabel', 'setupCaption', 'providerModel', 'providerEndpoint'],
    preferences: ['uiLangLabel', 'navTheme', 'navCensor'],
    pauses: ['pauseSessions', 'pauseAgents'],
    limits: ['advanced', 'dailyTokens', 'dailyCalls', 'dailyBudget'],
    voice: ['fire', 'homePersona'],
    speech: ['ttsTitle'],
    integrations: ['ecoWebhookTitle', 'advEcoApiTitle'],
    dossier: ['dossierTitle'],
    meta: ['tabMeta'],
  };
  input.oninput = () => {
    const query = input.value.toLocaleLowerCase().trim();
    for (const group of host.querySelectorAll('.directory-group')) {
      for (const button of group.querySelectorAll('[data-go]')) {
        const id = button.dataset.go;
        const words = [group.querySelector('h2').textContent, button.textContent, id];
        words.push(...(aliases[id] || []).map(k => t(k)));
        button.hidden = !words.join(' ').toLocaleLowerCase().includes(query);
      }
      group.hidden = !group.querySelector('button:not([hidden])');
    }
    none.hidden = !!host.querySelector('button:not([hidden])');
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) host.querySelector('button:not([hidden])')?.click();
  };
}

function renderContext(ctx, tab, group) {
  const { $, i18n: { t, esc }, store } = ctx;
  const context = $('#context-nav');
  context.hidden = ['overview', 'ecosystem', 'all'].includes(tab);
  if (context.hidden) return;
  const related = groups[group];
  const back = $('#return-to');
  const links = $('#section-tabs');
  const select = $('#section-picker');
  links.hidden = !related;
  select.parentElement.hidden = !related;
  back.hidden = !!related;
  if (!related) {
    const prev = history.state?.from;
    const target = prev && Object.hasOwn(pages, prev) && prev !== tab ? prev : group;
    back.dataset.go = target;
    back.querySelector('span').textContent = t(pages[target][0]);
    return;
  }
  const key = store.lang + ':' + group;
  if (links.dataset.key !== key) {
    links.dataset.key = key;
    links.innerHTML = related.map(id =>
      `<button type="button" data-go="${id}">${esc(t(pages[id][0]))}</button>`
    ).join('');
    select.replaceChildren(...related.map(id => new Option(t(pages[id][0]), id)));
  }
  select.value = tab;
  for (const el of links.querySelectorAll('button')) {
    if (el.dataset.go === tab) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
}

export function paintNavigation(ctx) {
  const { $, store, DESKTOP, i18n: { t } } = ctx;
  const tab = store.activeTab;
  const group = parent(tab);
  // The same live controls, listeners and form drafts follow both entry points.
  const tuning = $('#home-tuning');
  const slot = $(tab === 'voice' ? '#voice-tuning-slot' : '#tuning-slot');
  if (tuning.parentElement !== slot) slot.append(tuning);
  const keySlot = $(tab === 'model' ? '#model-key-slot' : '#key-slot');
  if ($('#setup').parentElement !== keySlot) keySlot.append($('#setup'));
  $('#key-save').textContent = t(tab === 'model' ? 'directConnectPreset' : 'directConnect');
  $('#key').placeholder = t('directOptional');
  document.body.dataset.tab = tab;
  document.body.dataset.group = group;
  for (const el of document.querySelectorAll('#workspace-tabs button')) {
    if (el.dataset.tabBtn === group && tab !== 'all') el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
  const pending = $('#notes-badge');
  const inboxLabel = pending.hidden ? t('tabNotes') : t('tabNotes') + ' · ' + t('notesOpenCount', { n: pending.textContent });
  $('#inbox').title = inboxLabel;
  $('#inbox').setAttribute('aria-label', inboxLabel);
  $('#inbox').setAttribute('aria-pressed', String(tab === 'notes'));
  $('#more-tools summary').title = t('navMore');
  $('#dt-start-bg').hidden = !DESKTOP || !store.state;
  for (const sec of document.querySelectorAll('section[data-tab]')) {
    const visible = sec.dataset.tab === tab || (tab === 'overview' && sec.id === 'log-card');
    sec.classList.toggle('is-tab-hidden', !visible);
    if (sec.dataset.available !== undefined) sec.hidden = !(sec.dataset.available === '1' && visible);
  }
  renderContext(ctx, tab, group);
  if (tab === 'all' || tab === 'ecosystem') renderIndex(ctx, tab === 'all');
  if (tab === 'ecosystem' && store.state) {
    const state = store.state;
    const count = state.adapters.filter(isConnected).length;
    const provider = state.modelProviders?.find(p => p.id === state.config.provider);
    const model = state.key.configured ?? state.key.present;
    const hints = {
      agents: count ? t('homeWired', { n: count }) : '',
      model: model ? provider?.label : t('dtKeyNeed'),
      anger: t(state.config.angerMode === 'progressive' ? 'homeProgressive' : 'homeFixed'),
      desktop: store.desktopInfo?.version && 'v' + store.desktopInfo.version,
    };
    for (const [id, text] of Object.entries(hints)) {
      const note = $('#settings-index [data-go="' + id + '"] small');
      if (note) note.textContent = text || '';
    }
  }
}

export function bindNavigation(ctx, go) {
  const { $ } = ctx;
  const tools = $('#more-tools');
  const closeMenu = () => {
    tools.open = false;
    tools.querySelector('summary').focus();
  };
  const openIndex = () => {
    go('all');
    $('#find-feature')?.select();
  };
  document.addEventListener('click', event => {
    if (!tools.contains(event.target)) tools.open = false;
    const button = event.target.closest('button[data-tab-btn], button[data-go]');
    if (!button || button.disabled) return;
    tools.open = false;
    const next = button.dataset.go || button.dataset.tabBtn;
    if (next === 'all') openIndex();
    else if (button.id === 'return-to' && history.state?.from === next) history.back();
    else go(next);
  });
  tools.addEventListener('focusout', event => {
    if (event.relatedTarget && !tools.contains(event.relatedTarget)) tools.open = false;
  });
  $('#section-picker').onchange = e => go(e.target.value);
  document.addEventListener('keydown', e => {
    if (e.isComposing || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && tools.open) { closeMenu(); return; }
    if (e.key === 'Escape' && ctx.store.activeTab === 'all' && !$('#find-feature').value) {
      if (history.state?.from) history.back();
      else go('overview');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      tools.open = false;
      openIndex();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'Escape' && !$('#return-to').hidden && !$('#context-nav').hidden) {
      $('#return-to').click();
      return;
    }
    if (e.key >= '1' && e.key <= String(SHORTCUTS.length)) {
      tools.open = false;
      go(SHORTCUTS[Number(e.key) - 1]);
      return;
    }
    const nav = e.target.closest('#workspace-tabs, #section-tabs');
    if (!nav || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const buttons = [...nav.querySelectorAll('button')];
    const index = buttons.indexOf(e.target);
    const step = e.key === 'ArrowLeft' ? -1 : 1;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
    e.preventDefault();
    buttons[next].click();
    buttons[next].focus({ preventScroll: true });
  });
}
