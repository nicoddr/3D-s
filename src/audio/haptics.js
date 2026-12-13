let hapticsEnabled = true;

export function setHapticsEnabled(enabled) {
  hapticsEnabled = Boolean(enabled);
  if (!hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore platforms that disallow vibrate without gesture
    }
  }
}

export function isHapticsEnabled() {
  return hapticsEnabled;
}

function pulse(pattern) {
  if (!hapticsEnabled) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore platforms that disallow vibrate without gesture
    }
  }
}

export function hapticRoll() {
  pulse([14, 24, 10]);
}

export function hapticImpact(intensity = 0.5) {
  const ms = Math.round(6 + Math.max(0, Math.min(1, intensity)) * 18);
  pulse(ms);
}

export function hapticSettle() {
  pulse([12, 32, 18]);
}

export function hapticTick() {
  pulse(7);
}
