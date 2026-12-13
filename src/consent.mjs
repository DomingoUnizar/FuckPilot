// Install-time consent: list the agents FuckPilot would wire and let the user pick.

/**
 * Turn the answer to "wire these agents?" into a list of adapter ids.
 * Empty answer / y / yes / all → every candidate; n / no / none → nothing; otherwise numbers (1-based)
 * or ids/names separated by commas or spaces. Returns null when the answer names something unknown.
 * @param {string} answer
 * @param {{ id: string, name: string }[]} candidates
 */
export function parseAdapterChoice(answer, candidates) {
  const a = String(answer ?? '').trim().toLowerCase();
  if (a === '' || /^(y|yes|all|s|si|sí|todos|是|好|全部)$/.test(a)) return candidates.map((c) => c.id);
  if (/^(n|no|none|ninguno|否|不|不要)$/.test(a)) return [];
  const picked = [];
  for (const token of a.split(/[\s,，、]+/).filter(Boolean)) {
    const n = Number(token);
    const hit = Number.isInteger(n) && n >= 1 && n <= candidates.length
      ? candidates[n - 1]
      : candidates.find((c) => c.id.toLowerCase() === token || c.name.toLowerCase().replace(/\s+/g, '') === token.replace(/\s+/g, ''));
    if (!hit) return null;
    if (!picked.includes(hit.id)) picked.push(hit.id);
  }
  return picked;
}
