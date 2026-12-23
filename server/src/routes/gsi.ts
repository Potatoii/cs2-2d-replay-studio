import { Router } from 'express';
import { gsiService } from '../services/gsiService';
import type { GsiPayload } from '../types';

export const gsiRouter = Router();

gsiRouter.post('/', (req, res) => {
  const payload = (req.body || {}) as GsiPayload;
  const state = gsiService.ingest(payload);
  res.json({ ok: true, state });
});

gsiRouter.get('/state', (_req, res) => {
  res.json({ state: gsiService.getLiveState() });
});
