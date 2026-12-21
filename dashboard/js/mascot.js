// Static poses from the Pilot pack. Speech is independent of supervision state.
// He is the user's friend: smug at rest, curious while an agent works. The last three are for roasting.
export const MASCOT_MOODS = Object.freeze({
  paused: 'hold',
  calm: 'pilot-0',
  watching: 'inspect',
  annoyed: 'pilot-3',
  furious: 'pilot-4',
  exploding: 'pilot-5',
});

export function renderMascotSvg(mood = 'calm', { speaking = false } = {}) {
  const key = Object.hasOwn(MASCOT_MOODS, mood) ? mood : 'calm';
  const sound = speaking ? '<path class="pet-mouth-speaking" d="M53 30l8-5m-6 10h8m-10 5 8 5" stroke="#ff414c" stroke-width="3"/>' : '';
  return `<svg viewBox="0 0 64 64" aria-hidden="true" data-mascot-mood="${key}">
    <image width="64" height="64" href="art/${MASCOT_MOODS[key]}.svg"/>${sound}
  </svg>`;
}
