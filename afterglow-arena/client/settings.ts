export interface Settings { sens: number; volume: number; shake: number; quality: number; name: string }
const KEY = 'afterglow.settings.v1';
const def: Settings = { sens: 1, volume: 0.7, shake: 1, quality: 2, name: '' };
export const settings: Settings = { ...def, ...safeParse(localStorage.getItem(KEY)) };
function safeParse(s: string | null) { try { return s ? JSON.parse(s) : {}; } catch { return {}; } }
export function saveSettings() { localStorage.setItem(KEY, JSON.stringify(settings)); }
