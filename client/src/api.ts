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

export function uploadDemo(
  file: File,
  onProgress?: (percent: number) => void
): Promise<ParsedDemo> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/demos/upload');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}') as {
          demo?: ParsedDemo;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && json.demo) {
          resolve(json.demo);
        } else {
          reject(new Error(json.error || `上传失败 (${xhr.status})`));
        }
      } catch {
        reject(new Error(`解析服务器响应失败 (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('网络错误，上传失败'));
    const formData = new FormData();
    formData.append('demo', file);
    xhr.send(formData);
  });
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
