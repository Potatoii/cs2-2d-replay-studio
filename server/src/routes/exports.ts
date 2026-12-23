import { spawn } from 'child_process';
import fs from 'fs';
import { Router } from 'express';
import { loadDemos } from '../config';
import { gsiService } from '../services/gsiService';
import { recorderService } from '../services/recorderService';
import type { ExportRequest } from '../types';

export const exportsRouter = Router();

exportsRouter.get('/', (_req, res) => {
  res.json({ jobs: recorderService.getJobs() });
});

exportsRouter.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('snapshot', {
    jobs: recorderService.getJobs(),
    gsi: gsiService.getLiveState(),
  });

  const onJobUpdate = (payload: unknown) => {
    sendEvent('job', payload);
  };
  const onGsiUpdate = (state: unknown) => {
    sendEvent('gsi', state);
  };

  recorderService.on('jobUpdate', onJobUpdate);
  gsiService.on('update', onGsiUpdate);

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 15_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    recorderService.off('jobUpdate', onJobUpdate);
    gsiService.off('update', onGsiUpdate);
  });
});

exportsRouter.post('/', (req, res) => {
  const body = req.body as Partial<ExportRequest>;
  if (!body.demoId || !body.playerSteamId) {
    res.status(400).json({ error: '缺少 demoId 或 playerSteamId' });
    return;
  }

  const demo = loadDemos().find((d) => d.id === body.demoId);
  if (!demo) {
    res.status(404).json({ error: '未找到对应的 Demo 记录' });
    return;
  }

  try {
    const job = recorderService.createAndStartJob(demo, {
      demoId: body.demoId,
      playerSteamId: String(body.playerSteamId),
      mode: body.mode === 'range' ? 'range' : 'full',
      startRound: body.startRound ? Number(body.startRound) : undefined,
      endRound: body.endRound ? Number(body.endRound) : undefined,
      width: body.width ? Number(body.width) : 1920,
      height: body.height ? Number(body.height) : 1080,
      fps: body.fps ? Number(body.fps) : 60,
      encoder: body.encoder || 'auto',
      engine: body.engine || 'cs2_ffmpeg',
      audioDevice: typeof body.audioDevice === 'string' ? body.audioDevice : undefined,
      showXray: Boolean(body.showXray),
      cleanHud: Boolean(body.cleanHud),
      quality: body.quality || 'balanced',
    });
    res.status(201).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

exportsRouter.post('/:id/stop', (req, res) => {
  try {
    const savePartial = req.body?.savePartial !== false;
    const job = recorderService.stopJob(req.params.id, savePartial);
    res.json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

exportsRouter.delete('/:id', (req, res) => {
  try {
    const ok = recorderService.deleteJob(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

exportsRouter.get('/:id/video', (req, res) => {
  const job = recorderService.getJob(req.params.id);
  if (!job || !job.outputFilePath || !fs.existsSync(job.outputFilePath)) {
    res.status(404).json({ error: '录像文件不存在' });
    return;
  }

  const stat = fs.statSync(job.outputFilePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (start >= fileSize || end >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    const stream = fs.createReadStream(job.outputFilePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
    });
    stream.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(job.outputFilePath).pipe(res);
  }
});

exportsRouter.get('/:id/download', (req, res) => {
  const job = recorderService.getJob(req.params.id);
  if (!job || !job.outputFilePath || !fs.existsSync(job.outputFilePath)) {
    res.status(404).json({ error: '录像文件不存在' });
    return;
  }
  res.download(job.outputFilePath, job.outputFileName);
});

exportsRouter.post('/:id/open-folder', (req, res) => {
  const job = recorderService.getJob(req.params.id);
  if (!job || !job.outputFilePath || !fs.existsSync(job.outputFilePath)) {
    res.status(404).json({ error: '录像文件不存在' });
    return;
  }
  try {
    spawn('explorer.exe', [`/select,${job.outputFilePath}`], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '打开文件夹失败' });
  }
});
