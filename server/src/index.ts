import compression from 'compression';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { SERVER_PORT, WORKSPACE_ROOT, ensureDataDirs } from './config';
import { avatarsRouter } from './routes/avatars';
import { demoRouter } from './routes/demo';
import { envRouter } from './routes/env';
import { exportsRouter } from './routes/exports';
import { gsiRouter } from './routes/gsi';
import { mapsRouter } from './routes/maps';
import { cs2Controller } from './services/cs2Controller';
import { detectEnvironment } from './services/envDetector';

ensureDataDirs();

const app = express();
app.use(cors());
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      // 跳过 SSE 事件流，避免压缩缓冲延迟
      if (req.path === '/api/exports/events') return false;
      return compression.filter(req, res);
    },
  })
);
app.use(express.json({ limit: '10mb' }));

// API 路由
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});
app.use('/api/env', envRouter);
app.use('/api/demos', demoRouter);
app.use('/api/avatars', avatarsRouter);
app.use('/api/exports', exportsRouter);
app.use('/api/gsi', gsiRouter);
app.use('/api/maps', mapsRouter);

// 生产构建时托管前端静态文件
const clientDist = path.join(WORKSPACE_ROOT, 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// 全局错误处理
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[SERVER ERROR]', err);
  res.status(500).json({ error: err.message || '服务器内部错误' });
});

// 进程退出时清理 CS2 临时配置文件
const handleShutdown = () => {
  try {
    cs2Controller.cleanup();
  } catch {
    // ignore
  }
  process.exit(0);
};
process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);

app.listen(SERVER_PORT, '0.0.0.0', () => {
  const env = detectEnvironment();
  console.log(`[CS2 2D Replay Studio] 服务已启动: http://0.0.0.0:${SERVER_PORT}`);
  console.log(
    `[ENV] OS=${env.os} | CS2=${env.cs2Found ? 'OK' : 'N/A'} | FFmpeg=${env.ffmpegFound ? env.ffmpegVersion : 'N/A'} | Encoder=${env.recommendedEncoder}`
  );
});
