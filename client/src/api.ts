import type {
  CacheStats,
  EnvConfig,
  EnvStatus,
  ExportJob,
  ExportRequest,
  ParsedDemo,
  ReplayData,
  WorkspaceDemoFile,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export async function fetchEnv(refresh = false): Promise<EnvStatus> {
  const data = await requestJson<{ env: EnvStatus }>(
    `/api/env${refresh ? '?refresh=1' : ''}`
  );
  return data.env;
}

export async function updateEnvConfig(config: Partial<EnvConfig>): Promise<EnvStatus> {
  const data = await requestJson<{ env: EnvStatus }>('/api/env', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  return data.env;
}

export async function fetchCacheStats(): Promise<CacheStats> {
  const data = await requestJson<{ cache: CacheStats }>('/api/env/cache');
  return data.cache;
}

export async function clearCache(
  target: 'avatars' | 'radars' | 'replays' | 'all'
): Promise<CacheStats> {
  const data = await requestJson<{ cache: CacheStats }>('/api/env/cache/clear', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target }),
  });
  return data.cache;
}

export async function fetchWorkspaceDemos(): Promise<WorkspaceDemoFile[]> {
  const data = await requestJson<{ files: WorkspaceDemoFile[] }>('/api/demos/workspace');
  return data.files;
}

export async function fetchDemos(): Promise<ParsedDemo[]> {
  const data = await requestJson<{ demos: ParsedDemo[] }>('/api/demos');
  return data.demos;
}

export async function importLocalDemo(fileName: string): Promise<ParsedDemo> {
  const data = await requestJson<{ demo: ParsedDemo }>('/api/demos/import-local', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName }),
  });
  return data.demo;
}

export async function deleteDemo(id: string): Promise<void> {
  await requestJson(`/api/demos/${id}`, { method: 'DELETE' });
}

export async function fetchDemoReplay(id: string): Promise<ReplayData> {
  const data = await requestJson<{ replay: ReplayData }>(`/api/demos/${id}/replay`);
  return data.replay;
}

export interface UploadProgressInfo {
  percent: number;
  phase: 'uploading' | 'parsing';
  wireSpeedMBps: number;
  effectiveSpeedMBps: number;
  uploadedRawBytes: number;
  totalRawBytes: number;
  uploadedWireBytes: number;
  compressed: boolean;
}

export interface UploadDemoOptions {
  maxWireMBps?: number;
  signal?: AbortSignal;
}

const ZIP_CHUNK_SIZE = 256 * 1024; // .zip 256 KB 小分片，杜绝局域网缓冲膨胀
const DEM_RAW_CHUNK_SIZE = 512 * 1024; // .dem 512 KB 原始分片（gzip 后约 180~240 KB）

async function compressBlobGzip(blob: Blob): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  if (typeof CompressionStream === 'function') {
    try {
      const stream = blob.stream().pipeThrough(new CompressionStream('gzip'));
      const buf = await new Response(stream).arrayBuffer();
      if (buf.byteLength > 0 && buf.byteLength < blob.size) {
        return { bytes: new Uint8Array(buf), compressed: true };
      }
    } catch {
      // 浏览器不支持或压缩异常时自动退回原始分片
    }
  }
  return { bytes: new Uint8Array(await blob.arrayBuffer()), compressed: false };
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function uploadDemo(
  file: File,
  onProgress?: (info: UploadProgressInfo) => void,
  options?: UploadDemoOptions
): Promise<ParsedDemo> {
  const maxWireMBps = options?.maxWireMBps ?? 6;
  const signal = options?.signal;
  const totalRawBytes = file.size;
  const isArchive = file.name.toLowerCase().endsWith('.zip');
  const chunkSize = isArchive ? ZIP_CHUNK_SIZE : DEM_RAW_CHUNK_SIZE;
  const totalChunks = Math.max(1, Math.ceil(totalRawBytes / chunkSize));

  let uploadId: string | null = null;
  let uploadedRawBytes = 0;
  let uploadedWireBytes = 0;
  let usedCompression = false;
  const startedAt = performance.now();

  try {
    const initData = await requestJson<{ uploadId: string }>('/api/demos/upload/chunk/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: file.name,
        fileSize: totalRawBytes,
        totalChunks,
      }),
      signal,
    });
    uploadId = initData.uploadId;

    for (let i = 0; i < totalChunks; i += 1) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const start = i * chunkSize;
      const end = Math.min(totalRawBytes, start + chunkSize);
      const rawSlice = file.slice(start, end);
      const { bytes, compressed } = isArchive
        ? { bytes: new Uint8Array(await rawSlice.arrayBuffer()), compressed: false }
        : await compressBlobGzip(rawSlice);
      if (compressed) usedCompression = true;

      const chunkSendStart = performance.now();
      const bodyBlob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: 'application/octet-stream',
      });
      const chunkRes = await fetch(`/api/demos/upload/chunk/${uploadId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Chunk-Index': String(i),
          'X-Chunk-Compressed': compressed ? 'gzip' : 'none',
        },
        body: bodyBlob,
        signal,
      });

      const chunkJson = (await chunkRes.json().catch(() => ({}))) as { error?: string };
      if (!chunkRes.ok) {
        throw new Error(chunkJson.error || `上传分片失败 (${chunkRes.status})`);
      }

      const wireLen = bytes.byteLength;
      uploadedRawBytes += end - start;
      uploadedWireBytes += wireLen;

      if (maxWireMBps > 0 && i < totalChunks - 1) {
        const elapsedMs = performance.now() - chunkSendStart;
        const targetMs = (wireLen / (maxWireMBps * 1024 * 1024)) * 1000;
        // 自适应呼吸空隙：即使物理链路慢于目标速率，也保证约 45% 空闲窗口不堵死代理与直播
        const minBreathingMs = Math.min(80, Math.round(elapsedMs * 0.45));
        const waitMs = Math.max(targetMs - elapsedMs, minBreathingMs);
        if (waitMs > 0) {
          await abortableSleep(waitMs, signal);
        }
      }

      const totalElapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
      const percent = Math.min(99, Math.round((uploadedRawBytes / totalRawBytes) * 100));
      onProgress?.({
        percent,
        phase: 'uploading',
        wireSpeedMBps: uploadedWireBytes / (1024 * 1024) / totalElapsedSec,
        effectiveSpeedMBps: uploadedRawBytes / (1024 * 1024) / totalElapsedSec,
        uploadedRawBytes,
        totalRawBytes,
        uploadedWireBytes,
        compressed: usedCompression,
      });
    }

    const finalElapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
    onProgress?.({
      percent: 100,
      phase: 'parsing',
      wireSpeedMBps: uploadedWireBytes / (1024 * 1024) / finalElapsedSec,
      effectiveSpeedMBps: uploadedRawBytes / (1024 * 1024) / finalElapsedSec,
      uploadedRawBytes: totalRawBytes,
      totalRawBytes,
      uploadedWireBytes,
      compressed: usedCompression,
    });

    const completeData = await requestJson<{ demo: ParsedDemo }>(
      `/api/demos/upload/chunk/${uploadId}/complete`,
      {
        method: 'POST',
        signal,
      }
    );
    uploadId = null;
    return completeData.demo;
  } catch (err) {
    if (uploadId) {
      void fetch(`/api/demos/upload/chunk/${uploadId}`, { method: 'DELETE' }).catch(() => {});
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('已取消上传');
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('已取消上传');
    }
    throw err;
  }
}

export async function fetchExports(): Promise<ExportJob[]> {
  const data = await requestJson<{ jobs: ExportJob[] }>('/api/exports');
  return data.jobs;
}

export async function createExportJob(req: ExportRequest): Promise<ExportJob> {
  const data = await requestJson<{ job: ExportJob }>('/api/exports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  return data.job;
}

export async function stopExportJob(id: string, savePartial = true): Promise<ExportJob> {
  const data = await requestJson<{ job: ExportJob }>(`/api/exports/${id}/stop`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ savePartial }),
  });
  return data.job;
}

export async function deleteExportJob(id: string): Promise<void> {
  await requestJson(`/api/exports/${id}`, { method: 'DELETE' });
}

export async function openExportFolder(id: string): Promise<void> {
  await requestJson(`/api/exports/${id}/open-folder`, { method: 'POST' });
}
