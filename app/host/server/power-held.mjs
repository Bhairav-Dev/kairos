/**
 * Whether the computer is holding a graphics card far below its own power limit.
 *
 * A laptop sets the card's power limit itself, from its battery, charger and firmware state. After the battery ran flat on a
 * generator, an HP OMEN held its GTX 1660 Ti at 30 W of 80 W with the charger in (20 W on battery), through two restarts, until a
 * hard reset: every model ran 5 to 10 times slower and nothing said why. nvidia-smi reports both numbers (enforced.power.limit and
 * power.default_limit, device-probes.mjs), so the app can say it.
 */

/** Below this share of the card's own limit, the card is held back. A desktop card set a little lower stays quiet. */
export const HELD_SHARE = 0.6;

/** The first card held back: { id, limitW, defaultW }, or null. `readings` are the host's own (readGpuTelemetry). */
export function powerHeldBack(readings) {
  for (const g of readings ?? []) {
    const limit = g?.powerLimitW, normal = g?.powerDefaultW;
    if (typeof limit === 'number' && typeof normal === 'number' && normal > 0 && limit > 0 && limit < normal * HELD_SHARE)
      return { id: g.id, limitW: Math.round(limit), defaultW: Math.round(normal) };
  }
  return null;
}

/** What to tell the person. One text for the window and the terminal. */
export function powerHeldText(held) {
  if (!held) return null;
  return `The graphics card is held at ${held.limitW} W of its ${held.defaultW} W, so models run much slower. ` +
    `On a laptop this is its own power setting: plug in the original charger firmly, and if it stays low, shut down, unplug the charger, ` +
    `hold the power button for 15 seconds, then start again.`;
}
