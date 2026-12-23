import { Router } from 'express';
import { getMapMeta, getMapRadarImage } from '../services/mapRadarService';

export const mapsRouter = Router();

mapsRouter.get('/:mapName/meta', async (req, res) => {
  try {
    const meta = await getMapMeta(req.params.mapName);
    res.json({ meta });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '获取地图信息失败' });
  }
});

mapsRouter.get('/:mapName/radar', async (req, res) => {
  const layer = req.query.layer === 'lower' ? 'lower' : 'default';
  try {
    const buf = await getMapRadarImage(req.params.mapName, layer);
    if (!buf) {
      res.status(404).json({ error: `未找到地图 ${req.params.mapName} (${layer}) 雷达底图` });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.send(buf);
  } catch {
    res.status(500).end();
  }
});
