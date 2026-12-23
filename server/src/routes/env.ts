import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { AVATARS_DIR, RADARS_DIR, REPLAYS_DIR, ensureDataDirs, saveSettings } from '../config';
import { detectEnvironment, invalidateEnvCache } from '../services/envDetector';
import type { EnvConfig } from '../types';

export const envRouter = Router();

function getDirStat(dir: string): { count: number; bytes: number } {
  if (!fs.existsSync(dir)) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile()) {
        count += 1;
        bytes += st.size;
      }
    } catch {
      // ignore
    }
  }
  return { count, bytes };
}

function clearDirFiles(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile()) fs.unlinkSync(full);
    } catch {
      // ignore
    }
  }
}

function buildCacheStats() {
  ensureDataDirs();
  return {
    avatars: getDirStat(AVATARS_DIR),
    radars: getDirStat(RADARS_DIR),
    replays: getDirStat(REPLAYS_DIR),
  };
}

envRouter.get('/cache', (_req, res) => {
  res.json({ cache: buildCacheStats() });
});

envRouter.post('/cache/clear', (req, res) => {
  const target = String(req.body?.target || '').trim();
  if (target === 'avatars' || target === 'all') clearDirFiles(AVATARS_DIR);
  if (target === 'radars' || target === 'all') clearDirFiles(RADARS_DIR);
  if (target === 'replays' || target === 'all') clearDirFiles(REPLAYS_DIR);
  res.json({ cache: buildCacheStats() });
});

envRouter.get('/', (req, res) => {
  const force = req.query.refresh === '1' || req.query.refresh === 'true';
  const env = detectEnvironment(force);
  res.json({ env });
});

envRouter.put('/', (req, res) => {
  const body = (req.body || {}) as Partial<EnvConfig>;
  const allowed: Partial<EnvConfig> = {};
  if (typeof body.cs2Path === 'string') allowed.cs2Path = body.cs2Path.trim();
  if (typeof body.ffmpegPath === 'string') allowed.ffmpegPath = body.ffmpegPath.trim();
  if (typeof body.hlaePath === 'string') allowed.hlaePath = body.hlaePath.trim();
  if (typeof body.steamPath === 'string') allowed.steamPath = body.steamPath.trim();
  if (typeof body.steamApiKey === 'string') allowed.steamApiKey = body.steamApiKey.trim();
  if (typeof body.defaultEncoder === 'string') allowed.defaultEncoder = body.defaultEncoder;
  if (typeof body.defaultAudioDevice === 'string') allowed.defaultAudioDevice = body.defaultAudioDevice;
  if (typeof body.defaultEngine === 'string') allowed.defaultEngine = body.defaultEngine;

  saveSettings(allowed);
  invalidateEnvCache();
  const env = detectEnvironment(true);
  res.json({ env });
});
