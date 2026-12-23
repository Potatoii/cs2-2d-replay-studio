import fs from 'fs';
import path from 'path';
import type { EnvConfig, ExportJob, ParsedDemo } from './types';

export const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');
export const DATA_DIR = path.join(WORKSPACE_ROOT, 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const AVATARS_DIR = path.join(DATA_DIR, 'avatars');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const RADARS_DIR = path.join(DATA_DIR, 'radars');
export const REPLAYS_DIR = path.join(DATA_DIR, 'replays');

const DEMOS_FILE = path.join(DATA_DIR, 'demos.json');
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const SERVER_PORT = Number(process.env.PORT || 3001);

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, UPLOADS_DIR, AVATARS_DIR, EXPORTS_DIR, RADARS_DIR, REPLAYS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile<T>(filePath: string, data: T): void {
  ensureDataDirs();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

export const DEFAULT_ENV_CONFIG: EnvConfig = {
  cs2Path: '',
  ffmpegPath: '',
  hlaePath: '',
  steamPath: '',
  steamApiKey: '',
  defaultEncoder: 'auto',
  defaultAudioDevice: '',
  defaultEngine: 'cs2_ffmpeg',
};

export function loadSettings(): EnvConfig {
  const saved = readJsonFile<Partial<EnvConfig>>(SETTINGS_FILE, {});
  return { ...DEFAULT_ENV_CONFIG, ...saved };
}

export function saveSettings(config: Partial<EnvConfig>): EnvConfig {
  const merged: EnvConfig = { ...loadSettings(), ...config };
  writeJsonFile(SETTINGS_FILE, merged);
  return merged;
}

export function loadDemos(): ParsedDemo[] {
  return readJsonFile<ParsedDemo[]>(DEMOS_FILE, []);
}

export function saveDemos(demos: ParsedDemo[]): void {
  writeJsonFile(DEMOS_FILE, demos);
}

export function loadJobs(): ExportJob[] {
  return readJsonFile<ExportJob[]>(JOBS_FILE, []);
}

export function saveJobs(jobs: ExportJob[]): void {
  writeJsonFile(JOBS_FILE, jobs);
}
