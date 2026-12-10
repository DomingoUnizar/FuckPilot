let uidCounter = 0;

export const MASCOT_MOODS = {
  paused: {
    leftBrow: 'M18 26 Q22.5 27.5 27 26',
    rightBrow: 'M37 26 Q41.5 27.5 46 26',
    mouth: 'M27 43 Q32 43.5 37 43',
    pupilDx: 0,
    pupilDy: 1,
    sleepy: true,
    sparks: false,
    vein: false,
    aura: false,
    watchingGlint: false,
  },
  calm: {
    leftBrow: 'M18 25 L27 25',
    rightBrow: 'M37 25 L46 25',
    mouth: 'M26 42 Q32 45.5 38 42',
    pupilDx: 0.4,
    pupilDy: 0,
    sleepy: false,
    sparks: false,
    vein: false,
    aura: false,
    watchingGlint: false,
  },
  watching: {
    leftBrow: 'M18 24.5 Q22.5 23.5 27 25',
    rightBrow: 'M37 25 Q41.5 23.5 46 24.5',
    mouth: 'M27 43 Q32 42 37 43',
    pupilDx: 1.2,
    pupilDy: -0.3,
    sleepy: false,
    sparks: false,
    vein: false,
    aura: false,
    watchingGlint: true,
  },
  annoyed: {
    leftBrow: 'M18 24 L27 27',
    rightBrow: 'M37 27 L46 24',
    mouth: 'M26 44.5 Q32 41 38 44.5',
    pupilDx: 0.5,
    pupilDy: -0.6,
    sleepy: false,
    sparks: true,
    vein: false,
    aura: false,
    watchingGlint: false,
  },
  furious: {
    leftBrow: 'M17 22 L28 28',
    rightBrow: 'M36 28 L47 22',
    mouth: 'M24.5 45.5 Q32 39.5 39.5 45.5',
    pupilDx: 0.2,
    pupilDy: -1.1,
    sleepy: false,
    sparks: true,
    vein: true,
    aura: false,
    watchingGlint: false,
  },
  exploding: {
    leftBrow: 'M15.5 20.5 L28 28.5',
    rightBrow: 'M36 28.5 L48.5 20.5',
    mouth: 'M24 44.5 Q32 37.5 40 44.5 Q32 47.5 24 44.5 Z',
    pupilDx: 0,
    pupilDy: -1.1,
    sleepy: false,
    sparks: true,
    vein: true,
    aura: true,
    watchingGlint: false,
    filledMouth: true,
  },
};

export function renderMascotSvg(mood = 'calm', { speaking = false, uid } = {}) {
  const key = Object.prototype.hasOwnProperty.call(MASCOT_MOODS, mood) ? mood : 'calm';
  const m = MASCOT_MOODS[key];
  const cleanUid = uid != null ? String(uid).replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const s = cleanUid || `m${++uidCounter}`;

  const faceGradId = `fp-face-${s}`;
  const hornGradId = `fp-horn-${s}`;
  const hornInnerId = `fp-horn-in-${s}`;
  const scleraId = `fp-sclera-${s}`;
  const auraId = `fp-aura-${s}`;

  const auraLayer = m.aura
    ? `<circle class="pet-aura" cx="32" cy="34" r="27" fill="url(#${auraId})"/>`
    : '';

  const sparksLayer = m.sparks
    ? `<g class="pet-sparks">
        <path d="M51 11 L57 6 M54 16 L61 14" stroke="#ff9f43" stroke-width="2.4" stroke-linecap="round"/>
        ${m.aura ? '<path d="M12 11 L6 6 M9 16 L3 14" stroke="#ff6b4a" stroke-width="2.2" stroke-linecap="round"/>' : ''}
      </g>`
    : '';

  const veinLayer = m.vein
    ? `<g class="pet-vein" stroke="#ffd166" stroke-width="1.9" stroke-linecap="round" fill="none">
        <path d="M44 19 Q45.5 21.5 48 22"/>
        <path d="M44 25 Q45.5 22.5 48 22"/>
        <path d="M42 22 Q44 22 44.5 19.5"/>
      </g>`
    : '';

  const zzzLayer = m.sleepy
    ? `<g class="pet-zzz" fill="none" stroke="#9e9eb8" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
        <path class="pet-zzz-1" d="M48 16 H53 L48 21 H53"/>
        <path class="pet-zzz-2" d="M54 9 H58.5 L54 13.5 H58.5"/>
      </g>`
    : '';

  const glintLayer = m.watchingGlint
    ? `<g class="pet-watch-glint" fill="none" stroke="#7dd3fc" stroke-width="1.8" stroke-linecap="round" opacity="0.85">
        <path d="M10 17 A10 10 0 0 1 17 10"/>
        <path d="M7 14 A14 14 0 0 1 14 7" opacity="0.55"/>
      </g>`
    : '';

  const eyesLayer = m.sleepy
    ? `<g class="pet-eyes-sleepy" fill="none" stroke="#3a0f12" stroke-width="2.4" stroke-linecap="round">
        <path d="M19 33 Q24 36.5 29 33"/>
        <path d="M35 33 Q40 36.5 45 33"/>
      </g>`
    : `<g class="pet-eyes">
        <ellipse cx="24" cy="33" rx="5.3" ry="5.6" fill="url(#${scleraId})"/>
        <ellipse cx="40" cy="33" rx="5.3" ry="5.6" fill="url(#${scleraId})"/>
        <circle cx="${(24 + m.pupilDx).toFixed(1)}" cy="${(33 + m.pupilDy).toFixed(1)}" r="2.45" fill="#16161a"/>
        <circle cx="${(40 + m.pupilDx).toFixed(1)}" cy="${(33 + m.pupilDy).toFixed(1)}" r="2.45" fill="#16161a"/>
        <circle cx="${(23.1 + m.pupilDx * 0.4).toFixed(1)}" cy="${(31.8 + m.pupilDy * 0.4).toFixed(1)}" r="0.95" fill="#ffffff" opacity="0.9"/>
        <circle cx="${(39.1 + m.pupilDx * 0.4).toFixed(1)}" cy="${(31.8 + m.pupilDy * 0.4).toFixed(1)}" r="0.95" fill="#ffffff" opacity="0.9"/>
      </g>`;

  const mouthLayer = speaking
    ? `<g class="pet-speaking-mouth-group">
        <ellipse class="pet-mouth-speaking" cx="32" cy="43.5" rx="5.5" ry="3.9" fill="#420c10"/>
        <ellipse class="pet-mouth-speaking" cx="32" cy="45" rx="2.9" ry="1.3" fill="#ff7c82" opacity="0.85"/>
        <path class="pet-voice-wave" d="M9 34 Q6.5 38 9 42 M55 34 Q57.5 38 55 42" stroke="#ff7b7f" stroke-width="1.8" stroke-linecap="round" fill="none" opacity="0.75"/>
      </g>`
    : (m.filledMouth
        ? `<path d="${m.mouth}" fill="#420c10" stroke="#2d070a" stroke-width="1.6" stroke-linejoin="round"/>`
        : `<path d="${m.mouth}" stroke="#420c10" stroke-width="2.4" stroke-linecap="round" fill="none"/>`);

  return `<svg viewBox="0 0 64 64" role="img" aria-hidden="true" data-mascot-mood="${key}">
    <defs>
      <radialGradient id="${faceGradId}" cx="38%" cy="28%" r="72%">
        <stop offset="0%" stop-color="#ff6d72"/>
        <stop offset="55%" stop-color="#e5484d"/>
        <stop offset="100%" stop-color="#a82026"/>
      </radialGradient>
      <linearGradient id="${hornGradId}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#d9383f"/>
        <stop offset="100%" stop-color="#7c1419"/>
      </linearGradient>
      <linearGradient id="${hornInnerId}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ff9397" stop-opacity="0.75"/>
        <stop offset="100%" stop-color="#c9353b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${scleraId}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="#e5e7ef"/>
      </linearGradient>
      <radialGradient id="${auraId}" cx="50%" cy="50%" r="50%">
        <stop offset="55%" stop-color="#ff4d3d" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#ff4d3d" stop-opacity="0"/>
      </radialGradient>
    </defs>
    ${auraLayer}
    ${sparksLayer}
    ${zzzLayer}
    ${glintLayer}
    <path d="M19 20 C13.5 13 13 7.5 17 5.5 C21 9.5 24 14 26 17 Z" fill="url(#${hornGradId})"/>
    <path d="M18.5 17 C16 12.5 15.8 9.2 17.5 7.8 C19.5 10.5 21.3 13.4 22.8 15.8 Z" fill="url(#${hornInnerId})"/>
    <path d="M45 20 C50.5 13 51 7.5 47 5.5 C43 9.5 40 14 38 17 Z" fill="url(#${hornGradId})"/>
    <path d="M45.5 17 C48 12.5 48.2 9.2 46.5 7.8 C44.5 10.5 42.7 13.4 41.2 15.8 Z" fill="url(#${hornInnerId})"/>
    <rect x="13" y="16" width="38" height="36" rx="16" fill="url(#${faceGradId})"/>
    <path d="M19 21 Q32 17 45 21" stroke="#ff9a9e" stroke-width="1.3" stroke-linecap="round" fill="none" opacity="0.45"/>
    ${veinLayer}
    ${eyesLayer}
    <path d="${m.leftBrow}" stroke="#3a0f12" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    <path d="${m.rightBrow}" stroke="#3a0f12" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    ${mouthLayer}
  </svg>`;
}
