import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import {
  UPLOADS_DIR,
  WORKSPACE_ROOT,
  ensureDataDirs,
  loadDemos,
  saveDemos,
} from '../config';
import { parseDemoFile } from '../services/demoParser';
import { deleteReplayCache, getOrBuildReplay } from '../services/replayExtractor';
import type { ParsedDemo, WorkspaceDemoFile } from '../types';

ensureDataDirs();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDataDirs();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.dem';
    cb(null, `${Date.now()}_${uuidv4().slice(0, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 1024 * 1024 * 1024, // 1 GB
  },
  fileFilter: (_req, file, cb) => {
    if (file.originalname.toLowerCase().endsWith('.dem')) {
      cb(null, true);
    } else {
      cb(new Error('仅支持上传 .dem 格式的 CS2 Demo 文件'));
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

demoRouter.get('/:id', (req, res) => {
  const demo = loadDemos().find((d) => d.id === req.params.id);
  if (!demo) {
    res.status(404).json({ error: '未找到对应的 Demo 记录' });
    return;
  }
  res.json({ demo });
});

demoRouter.post('/upload', upload.single('demo'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: '请选择一个 .dem 文件上传' });
    return;
  }

  try {
    // 兼容 multer latin1 编码的中文文件名
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const parsed = parseDemoFile(req.file.path, originalName, 'upload');
    const demos = loadDemos();
    demos.unshift(parsed);
    saveDemos(demos);
    res.json({ demo: parsed });
  } catch (err) {
    try {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    } catch {
      // ignore
    }
    res.status(400).json({
      error: `解析 Demo 失败: ${err instanceof Error ? err.message : String(err)}`,
    });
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
