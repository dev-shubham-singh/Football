export const DEFAULTS = { quality: 'auto', opacity: 0.75, size: 1, vibration: false, sound: 0.8, music: 0.5, camera: 'broadcast', difficulty: 'amateur', duration: 4, time: 'evening' };
export function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem('ss3d.' + key)); return v ?? fallback; } catch { return fallback; }
}
export function save(key, value) { try { localStorage.setItem('ss3d.' + key, JSON.stringify(value)); } catch { /* private mode */ } }
export const settings = { ...DEFAULTS, ...load('settings', {}) };
export const saveSettings = () => save('settings', settings);
