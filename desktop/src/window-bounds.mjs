export const DEFAULT_WINDOW_WIDTH = 780;
export const DEFAULT_WINDOW_HEIGHT = 880;
export const MIN_WINDOW_WIDTH = 420;
export const MIN_WINDOW_HEIGHT = 600;

export function resolveMainWindowBounds(savedBounds, screenApi) {
  const hasSaved = savedBounds
    && typeof savedBounds === 'object'
    && !Array.isArray(savedBounds)
    && Number.isFinite(Number(savedBounds.x))
    && Number.isFinite(Number(savedBounds.y))
    && Number.isFinite(Number(savedBounds.width))
    && Number.isFinite(Number(savedBounds.height));

  let display = null;
  try {
    if (hasSaved) {
      const rect = {
        x: Math.round(Number(savedBounds.x)),
        y: Math.round(Number(savedBounds.y)),
        width: Math.max(MIN_WINDOW_WIDTH, Math.round(Number(savedBounds.width))),
        height: Math.max(MIN_WINDOW_HEIGHT, Math.round(Number(savedBounds.height))),
      };
      display = screenApi?.getDisplayMatching?.(rect)
        || screenApi?.getDisplayNearestPoint?.({ x: rect.x, y: rect.y })
        || screenApi?.getPrimaryDisplay?.();
    } else {
      display = screenApi?.getPrimaryDisplay?.();
    }
  } catch {}

  const wa = display?.workArea || display?.bounds || { x: 0, y: 0, width: 1280, height: 800 };
  const waX = Number(wa.x) || 0;
  const waY = Number(wa.y) || 0;
  const waW = Math.max(MIN_WINDOW_WIDTH, Number(wa.width) || 1280);
  const waH = Math.max(MIN_WINDOW_HEIGHT, Number(wa.height) || 800);

  if (!hasSaved) {
    return {
      width: Math.min(DEFAULT_WINDOW_WIDTH, waW),
      height: Math.min(DEFAULT_WINDOW_HEIGHT, waH),
    };
  }

  const width = Math.min(waW, Math.max(MIN_WINDOW_WIDTH, Math.min(2400, Math.round(Number(savedBounds.width)))));
  const height = Math.min(waH, Math.max(MIN_WINDOW_HEIGHT, Math.min(1800, Math.round(Number(savedBounds.height)))));
  const maxX = Math.max(waX, waX + waW - width);
  const maxY = Math.max(waY, waY + waH - height);
  const x = Math.min(maxX, Math.max(waX, Math.round(Number(savedBounds.x))));
  const y = Math.min(maxY, Math.max(waY, Math.round(Number(savedBounds.y))));

  return { x, y, width, height };
}
