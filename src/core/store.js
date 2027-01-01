export const DEFAULTS = { quality: 'auto', opacity: 0.75, size: 1, vibration: false, sound: 0.8, music: 0.5, camera: 'broadcast', difficulty: 'amateur', duration: 4, time: 'day', extraButtons: false, profile: 'Shubham', fps: 60, perf: false };
export function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem('ss3d.' + key)); return v ?? fallback; } catch { return fallback; }
}
export function save(key, value) { try { localStorage.setItem('ss3d.' + key, JSON.stringify(value)); } catch { /* private mode */ } }
const stored = load('settings', {});
// Version 2 made daytime the default; move earlier saves across once.
if (!stored.v) stored.time = 'day';
export const settings = { ...DEFAULTS, ...stored, v: 2 };
export const saveSettings = () => save('settings', settings);
