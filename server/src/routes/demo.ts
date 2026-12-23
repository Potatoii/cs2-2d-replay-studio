import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { promisify } from 'util';
import express, { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';

const gunzipAsync = promisify(zlib.gunzip);
const MAX_DEMO_SIZE_BYTES = 1024 * 1024 * 1024; // 1 GB
const CHUNK_SESSION_TTL_MS = 30 * 60 * 1000; // 30 min

interface ChunkUploadSession {
  uploadId: string;
  originalName: string;
  fileSize: number;
  expectedChunks: number;
  receivedChunks: number;
  rawBytes: number;
  tmpPath: string;
  createdAt: number;
  lastActivityAt: number;
}

const chunkSessions = new Map<string, ChunkUploadSession>();

function removeChunkSession(uploadId: string, unlinkTmp = true): ChunkUploadSession | undefined {
  const session = chunkSessions.get(uploadId);
  if (!session) return undefined;
  chunkSessions.delete(uploadId);
  if (unlinkTmp) {
    try {
      if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
    } catch {
      // ignore
    }
  }
  return session;
}

function cleanupStaleChunkSessions(): void {
  const now = Date.now();
  for (const [id, session] of chunkSessions.entries()) {
    if (now - session.lastActivityAt > CHUNK_SESSION_TTL_MS) {
      removeChunkSession(id, true);
    }
  }
}
import {
  UPLOADS_DIR,
  WORKSPACE_ROOT,
  ensureDataDirs,
  loadDemos,
  saveDemos,
} from '../config';
import { parseDemoFile } from '../services/demoParser';
import { deleteReplayCache, getOrBuildReplay } from '../services/replayExtractor';
import { extractFirstDemFromZip } from '../services/zipExtractor';
import type { ParsedDemo, WorkspaceDemoFile } from '../types';

function isSupportedDemoFileName(name: string): boolean {
  const low = name.toLowerCase();
  return low.endsWith('.dem') || low.endsWith('.zip');
}

ensureDataDirs();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDataDirs();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() === '.zip' ? '.zip' : '.dem';
    cb(null, `${Date.now()}_${uuidv4().slice(0, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 1024 * 1024 * 1024, // 1 GB
  },
  fileFilter: (_req, file, cb) => {
    if (isSupportedDemoFileName(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('仅支持上传 .dem 或 .zip 格式的 CS2 Demo 文件'));
    }
  },
});

export const demoRouter = Router();

demoRouter.get('/workspace', (_req, res) => {
  try {
    const demos = loadDemos();
    const entries = fs.readdirSync(WORKSPACE_ROOT, { withFileTypes: true });
    const files: WorkspaceDemoFile[] = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.dem'))
      .map((e) => {
        const fullPath = path.join(WORKSPACE_ROOT, e.name);
        const stat = fs.statSync(fullPath);
        const imported = demos.find(
          (d) => d.source === 'workspace' && path.resolve(d.filePath) === path.resolve(fullPath)
        );
        return {
          fileName: e.name,
          fileSize: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          importedDemoId: imported?.id,
        };
      })
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));

    res.json({ files });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '扫描工作区失败' });
  }
});

demoRouter.get('/', (_req, res) => {
  res.json({ demos: loadDemos() });
});

demoRouter.post('/upload/chunk/init', (req, res) => {
  cleanupStaleChunkSessions();
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  const fileSize = Number(req.body?.fileSize);
  const totalChunks = Number(req.body?.totalChunks);

  if (!fileName || !isSupportedDemoFileName(fileName)) {
    res.status(400).json({ error: '仅支持上传 .dem 或 .zip 格式的 CS2 Demo 文件' });
    return;
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_DEMO_SIZE_BYTES) {
    res.status(400).json({ error: '无效的文件大小（最大支持 1 GB）' });
    return;
  }
  if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 16384) {
    res.status(400).json({ error: '无效的分片数量' });
    return;
  }

  ensureDataDirs();
  const uploadId = uuidv4();
  const tmpPath = path.join(UPLOADS_DIR, `chunk_${uploadId}.part`);
  fs.writeFileSync(tmpPath, '');

  const now = Date.now();
  chunkSessions.set(uploadId, {
    uploadId,
    originalName: path.basename(fileName),
    fileSize,
    expectedChunks: totalChunks,
    receivedChunks: 0,
    rawBytes: 0,
    tmpPath,
    createdAt: now,
    lastActivityAt: now,
  });

  res.json({ uploadId });
});

demoRouter.post(
  '/upload/chunk/:uploadId',
  express.raw({ type: 'application/octet-stream', limit: '8mb' }),
  async (req, res) => {
    const uploadId = req.params.uploadId;
    const session = chunkSessions.get(uploadId);
    if (!session) {
      res.status(404).json({ error: '上传会话不存在或已过期' });
      return;
    }

    const chunkIndex = Number(req.headers['x-chunk-index']);
    if (!Number.isInteger(chunkIndex) || chunkIndex !== session.receivedChunks) {
      res.status(409).json({
        error: `分片顺序不匹配（期望 ${session.receivedChunks}，收到 ${chunkIndex}）`,
      });
      return;
    }

    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: '分片数据格式无效' });
      return;
    }

    try {
      const isGzip = String(req.headers['x-chunk-compressed'] || '').toLowerCase() === 'gzip';
      const rawBuf = isGzip ? await gunzipAsync(req.body) : req.body;

      if (session.rawBytes + rawBuf.length > MAX_DEMO_SIZE_BYTES) {
        removeChunkSession(uploadId, true);
        res.status(413).json({ error: '文件超过 1 GB 上限' });
        return;
      }

      await fs.promises.appendFile(session.tmpPath, rawBuf);
      session.receivedChunks += 1;
      session.rawBytes += rawBuf.length;
      session.lastActivityAt = Date.now();

      res.json({
        ok: true,
        receivedChunks: session.receivedChunks,
        rawBytes: session.rawBytes,
      });
    } catch (err) {
      res.status(400).json({
        error: `写入分片失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
);

demoRouter.post('/upload/chunk/:uploadId/complete', async (req, res) => {
  const uploadId = req.params.uploadId;
  const session = chunkSessions.get(uploadId);
  if (!session) {
    res.status(404).json({ error: '上传会话不存在或已过期' });
    return;
  }
  if (session.receivedChunks !== session.expectedChunks) {
    res.status(400).json({
      error: `分片未传完（已收 ${session.receivedChunks}/${session.expectedChunks}）`,
    });
    return;
  }

  removeChunkSession(uploadId, false);
  const isZip = session.originalName.toLowerCase().endsWith('.zip');
  const finalDemPath = path.join(UPLOADS_DIR, `${Date.now()}_${uuidv4().slice(0, 8)}.dem`);
  let readyForParse = false;

  try {
    let displayName = session.originalName;
    if (isZip) {
      const extracted = await extractFirstDemFromZip(
        session.tmpPath,
        finalDemPath,
        MAX_DEMO_SIZE_BYTES
      );
      displayName = extracted.demFileName;
      try {
        if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
      } catch {
        // ignore
      }
      readyForParse = true;
    } else {
      fs.renameSync(session.tmpPath, finalDemPath);
      readyForParse = true;
    }

    const parsed = parseDemoFile(finalDemPath, displayName, 'upload');
    const demos = loadDemos();
    demos.unshift(parsed);
    saveDemos(demos);
    res.json({ demo: parsed });
  } catch (err) {
    try {
      if (fs.existsSync(session.tmpPath)) fs.unlinkSync(session.tmpPath);
    } catch {
      // ignore
    }
    if (readyForParse) {
      try {
        if (fs.existsSync(finalDemPath)) fs.unlinkSync(finalDemPath);
      } catch {
        // ignore
      }
    }
    res.status(400).json({
      error: `${isZip ? '解压或解析 Demo 失败' : '解析 Demo 失败'}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
  }
});

demoRouter.delete('/upload/chunk/:uploadId', (req, res) => {
  removeChunkSession(req.params.uploadId, true);
  res.json({ ok: true });
});

demoRouter.get('/:id', (req, res) => {
  const demo = loadDemos().find((d) => d.id === req.params.id);
  if (!demo) {
    res.status(404).json({ error: '未找到对应的 Demo 记录' });
    return;
  }
  res.json({ demo });
});

demoRouter.post('/upload', upload.single('demo'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: '请选择一个 .dem 或 .zip 文件上传' });
    return;
  }

  // 兼容 multer latin1 编码的中文文件名
  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  const isZip = originalName.toLowerCase().endsWith('.zip');
  let targetDemPath = req.file.path;

  try {
    let displayName = originalName;
    if (isZip) {
      targetDemPath = path.join(UPLOADS_DIR, `${Date.now()}_${uuidv4().slice(0, 8)}.dem`);
      const extracted = await extractFirstDemFromZip(
        req.file.path,
        targetDemPath,
        MAX_DEMO_SIZE_BYTES
      );
      displayName = extracted.demFileName;
    }

    const parsed = parseDemoFile(targetDemPath, displayName, 'upload');
    const demos = loadDemos();
    demos.unshift(parsed);
    saveDemos(demos);
    res.json({ demo: parsed });
  } catch (err) {
    try {
      if (targetDemPath !== req.file.path && fs.existsSync(targetDemPath)) {
        fs.unlinkSync(targetDemPath);
      }
      if (!isZip && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    } catch {
      // ignore
    }
    res.status(400).json({
      error: `${isZip ? '解压或解析 Demo 失败' : '解析 Demo 失败'}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
  } finally {
    if (isZip) {
      try {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      } catch {
        // ignore
      }
    }
  }
});

demoRouter.post('/import-local', (req, res) => {
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    res.status(400).json({ error: '无效的本地 Demo 文件名' });
    return;
  }
  if (!fileName.toLowerCase().endsWith('.dem')) {
    res.status(400).json({ error: '仅支持导入 .dem 文件' });
    return;
  }

  const fullPath = path.resolve(WORKSPACE_ROOT, fileName);
  if (!fullPath.startsWith(path.resolve(WORKSPACE_ROOT))) {
    res.status(403).json({ error: '禁止访问工作区外的文件' });
    return;
  }
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: `未找到文件: ${fileName}` });
    return;
  }

  try {
    const demos = loadDemos();
    const existing = demos.find(
      (d) => d.source === 'workspace' && path.resolve(d.filePath) === fullPath
    );
    const parsed: ParsedDemo = parseDemoFile(fullPath, fileName, 'workspace');
    if (existing) {
      // 保留原有 id，刷新解析数据
      parsed.id = existing.id;
      const idx = demos.findIndex((d) => d.id === existing.id);
      demos[idx] = parsed;
    } else {
      demos.unshift(parsed);
    }
    saveDemos(demos);
    res.json({ demo: parsed });
  } catch (err) {
    res.status(400).json({
      error: `解析本地 Demo 失败: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

demoRouter.get('/:id/replay', async (req, res) => {
  const demo = loadDemos().find((d) => d.id === req.params.id);
  if (!demo) {
    res.status(404).json({ error: '未找到对应的 Demo 记录' });
    return;
  }
  try {
    const replay = await getOrBuildReplay(demo);
    res.json({ replay });
  } catch (err) {
    res.status(500).json({
      error: `生成 2D 回放数据失败: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

demoRouter.delete('/:id', (req, res) => {
  const demos = loadDemos();
  const idx = demos.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: '未找到对应的 Demo' });
    return;
  }
  const [removed] = demos.splice(idx, 1);
  if (removed.source === 'upload' && removed.filePath && fs.existsSync(removed.filePath)) {
    try {
      fs.unlinkSync(removed.filePath);
    } catch {
      // ignore
    }
  }
  deleteReplayCache(removed.id);
  saveDemos(demos);
  res.json({ ok: true });
});
