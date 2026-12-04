import { z } from 'zod';
import { SETTINGS_KEY } from './constants';
import { ClassIdSchema, RaceIdSchema, type ClassId, type RaceId } from './schema';
import { readJson, writeJson, type StorageLike } from './storage';

/**
 * `offset` (the timing offset in ms, ±150) and `hist` (the last 20 signed timing errors) are set by the summary's
 * calibration (presentation requirement 17.5); they are present only once stored. `graphics` is the Graphics
 * setting (presentation requirement 25.9): `auto` picks the renderer from the device, `world` is "3D", `flat` is
 * "Simple 2D".
 */
export type Settings = {
  calm: boolean;
  assist: boolean;
  mute: boolean;
  heroClass: ClassId;
  heroRace: RaceId;
  graphics: Graphics;
  offset?: number;
  hist?: number[];
};

export const GraphicsSchema = z.enum(['auto', 'world', 'flat']);
export type Graphics = z.infer<typeof GraphicsSchema>;

const OFFSET_MAX = 150;
const HIST_MAX = 20;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  calm: false,
  assist: false,
  mute: false,
  heroClass: 'wanderer',
  heroRace: 'human',
  graphics: 'auto',
});

/** Stored settings merged over the defaults; unknown or mistyped values fall back to their default. */
export function loadSettings(storage: StorageLike | null): Settings {
  const stored = readJson(storage, SETTINGS_KEY);
  const s: Record<string, unknown> = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const bool = (key: 'calm' | 'assist' | 'mute'): boolean =>
    typeof s[key] === 'boolean' ? (s[key] as boolean) : DEFAULT_SETTINGS[key];
  const heroClass = ClassIdSchema.safeParse(s['heroClass']);
  const heroRace = RaceIdSchema.safeParse(s['heroRace']);
  const graphics = GraphicsSchema.safeParse(s['graphics']);
  const out: Settings = {
    calm: bool('calm'),
    assist: bool('assist'),
    mute: bool('mute'),
    heroClass: heroClass.success ? heroClass.data : DEFAULT_SETTINGS.heroClass,
    heroRace: heroRace.success ? heroRace.data : DEFAULT_SETTINGS.heroRace,
    graphics: graphics.success ? graphics.data : DEFAULT_SETTINGS.graphics,
  };
  const offset = s['offset'];
  if (typeof offset === 'number' && Number.isFinite(offset)) out.offset = Math.min(OFFSET_MAX, Math.max(-OFFSET_MAX, offset));
  const hist = s['hist'];
  if (Array.isArray(hist)) out.hist = hist.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).slice(-HIST_MAX);
  return out;
}

/** Writes the whole settings record. */
export function saveSettings(storage: StorageLike | null, s: Settings): void {
  writeJson(storage, SETTINGS_KEY, s);
}
