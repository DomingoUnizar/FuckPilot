import { HOOK_ADAPTERS, WEB_ADAPTERS } from '../adapters/index.mjs';
import { antigravitySurface } from '../antigravity-sidecar.mjs';
import { sha1 } from '../util.mjs';

// The App can have multiple open panes. A Stop is not a focus event.
// Bind user selection to a session, never to the position of a changing list.
export function quickTargets(state, now = Date.now()) {
  return Object.entries(state.sessions).flatMap(([key, s]) => {
    if (!s.sessionId || s.sessionId === 'new' || s.protocolStopped || s.protocolV1 ||
        !s.lastSeen || now - s.lastSeen > 3 * 3600e3 ||
        key !== s.adapter + ':' + s.sessionId ||
        (!Object.hasOwn(HOOK_ADAPTERS, s.adapter) && !Object.hasOwn(WEB_ADAPTERS, s.adapter))) return [];
    const surface = antigravitySurface(s);
    return [{ key, s, ref: sha1('quick-target:' + key), surface }];
  }).sort((a, b) => b.s.lastSeen - a.s.lastSeen);
}

export function targetOptions(state) {
  return quickTargets(state).map(({ ref, s, surface }) => ({
    ref, surface, name: (HOOK_ADAPTERS[s.adapter] || WEB_ADAPTERS[s.adapter]).name,
    lastSeen: s.lastSeen,
  }));
}
