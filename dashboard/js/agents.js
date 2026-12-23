// Is an agent really connected? For Codex the hooks being in place is not enough: Codex itself has to allow them.

/** States exported by older versions only know `installed`. */
export const isConnected = (agent) => !!(agent.connected ?? agent.installed);

/** Hooks in place, but the agent does not run them (yet). */
export const isStuck = (agent) => !!agent.installed && !isConnected(agent) && agent.approval?.state !== 'checking';

const STEPS = { pending: 'codexPending', disabled: 'codexDisabled', off: 'codexOff' };
/** What Codex said about our hooks, in one sentence. */
export function approvalNote(t, { state, hooks }) {
  if (state === 'checking') return '';
  return state === 'approved' ? t('codexAllowed', { n: hooks }) : t(STEPS[state] || 'codexUnknown');
}
