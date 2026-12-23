import { Router } from 'express';
import { getPlayerAvatar } from '../services/avatarService';

export const avatarsRouter = Router();

avatarsRouter.get('/:steamid', async (req, res) => {
  const steamid = String(req.params.steamid || '').trim();
  const name = typeof req.query.name === 'string' ? req.query.name : '?';
  const side = req.query.side === 't' ? 't' : 'ct';

  try {
    const result = await getPlayerAvatar(steamid, name, side);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('X-Avatar-Source', result.source);
    if (result.source === 'fallback_svg') {
      res.setHeader('Cache-Control', 'public, max-age=120');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
    res.send(result.buffer);
  } catch {
    res.status(500).end();
  }
});
