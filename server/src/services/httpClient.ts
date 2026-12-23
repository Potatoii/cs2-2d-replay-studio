import { execFile, execFileSync } from 'child_process';

export interface HttpGetResult {
  status: number;
  contentType: string;
  body: Buffer;
}

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const META_MARKER = '\n__CS2CURLMETA__:';

let cachedProxyUrl: string | null | undefined = undefined;
let cachedProxyAt = 0;

export function getSystemProxyUrl(): string | null {
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy;
  if (envProxy) return envProxy.startsWith('http') || envProxy.startsWith('socks') ? envProxy : `http://${envProxy}`;

  // 缓存 60 秒避免频繁读取 Windows 注册表
  if (cachedProxyUrl !== undefined && Date.now() - cachedProxyAt < 60_000) {
    return cachedProxyUrl;
  }
  cachedProxyAt = Date.now();

  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '$p = Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" -ErrorAction SilentlyContinue; if ($p.ProxyEnable -eq 1 -and $p.ProxyServer) { $p.ProxyServer }',
        ],
        { encoding: 'utf-8', timeout: 3000, windowsHide: true }
      ).trim();

      if (out) {
        let server = out;
        if (out.includes('=')) {
          const parts = out.split(';');
          const httpsPart = parts.find((p) => p.toLowerCase().startsWith('https='));
          const httpPart = parts.find((p) => p.toLowerCase().startsWith('http='));
          const picked = httpsPart || httpPart || parts[0];
          server = picked.split('=').slice(1).join('=');
        }
        server = server.trim();
        if (server) {
          cachedProxyUrl =
            server.startsWith('http') || server.startsWith('socks')
              ? server
              : `http://${server}`;
          return cachedProxyUrl;
        }
      }
    } catch {
      // ignore registry read error
    }
  }

  cachedProxyUrl = null;
  return null;
}

function requestViaCurl(
  targetUrl: string,
  proxyUrl: string,
  timeoutMs: number
): Promise<HttpGetResult> {
  return new Promise((resolve, reject) => {
    const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const maxSec = Math.max(3, Math.ceil(timeoutMs / 1000));
    const args = [
      '-sSL',
      '--max-time',
      String(maxSec),
      '--connect-timeout',
      String(Math.min(maxSec, 6)),
      '-A',
      DEFAULT_UA,
      '-x',
      proxyUrl,
      '-w',
      `${META_MARKER}%{http_code}|%{content_type}`,
      targetUrl,
    ];

    execFile(
      curlBin,
      args,
      {
        encoding: 'buffer',
        maxBuffer: 25 * 1024 * 1024,
        timeout: timeoutMs + 3000,
        windowsHide: true,
      },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
        const markerBuf = Buffer.from(META_MARKER, 'utf-8');
        const idx = buf.lastIndexOf(markerBuf);
        if (idx === -1) {
          resolve({ status: 200, contentType: '', body: buf });
          return;
        }
        const body = buf.subarray(0, idx);
        const metaStr = buf.subarray(idx + markerBuf.length).toString('utf-8').trim();
        const sepIdx = metaStr.indexOf('|');
        const status = Number(sepIdx >= 0 ? metaStr.slice(0, sepIdx) : metaStr) || 0;
        const contentType = sepIdx >= 0 ? metaStr.slice(sepIdx + 1) : '';
        resolve({ status, contentType, body });
      }
    );
  });
}

async function directFetch(url: string, timeoutMs = 8000): Promise<HttpGetResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_UA,
        Accept: '*/*',
      },
    });
    const arr = await res.arrayBuffer();
    return {
      status: res.status,
      contentType: res.headers.get('content-type') || '',
      body: Buffer.from(arr),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function smartGet(url: string, timeoutMs = 10_000): Promise<HttpGetResult> {
  const proxyUrl = getSystemProxyUrl();
  if (proxyUrl) {
    try {
      return await requestViaCurl(url, proxyUrl, timeoutMs);
    } catch {
      return directFetch(url, timeoutMs);
    }
  }
  return directFetch(url, timeoutMs);
}
