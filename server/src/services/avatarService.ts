import fs from 'fs';
import path from 'path';
import { AVATARS_DIR, ensureDataDirs } from '../config';
import type { TeamSide } from '../types';
import { detectEnvironment } from './envDetector';
import { smartGet } from './httpClient';

const STEAM_ID64_BASE = 76561197960265728n;

export interface AvatarResult {
  buffer: Buffer;
  contentType: string;
  source: 'cache' | 'steam_local' | 'miniprofile' | 'steam_api' | 'fallback_svg';
}

const inFlight = new Map<string, Promise<AvatarResult>>();
const negativeCache = new Map<string, number>(); // steamid -> retryAfter timestamp
const NEGATIVE_TTL_MS = 30 * 1000; // 30秒内不重复骚扰限流接口，网络恢复后可快速重试

// 简单串行节流，避免一次请求 10 个头像触发 Steam 429
let lastFetchAt = 0;
const MIN_FETCH_GAP_MS = 180;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function throttleSteamRequest(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, lastFetchAt + MIN_FETCH_GAP_MS - now);
  lastFetchAt = now + wait;
  if (wait > 0) await sleep(wait);
}

export function isValidSteamId64(steamid: string): boolean {
  if (!/^\d{17}$/.test(steamid)) return false;
  try {
    return BigInt(steamid) > STEAM_ID64_BASE;
  } catch {
    return false;
  }
}

export function steamId64ToAccountId(steamid: string): string {
  try {
    const id = BigInt(steamid);
    if (id > STEAM_ID64_BASE) {
      return (id - STEAM_ID64_BASE).toString();
    }
    return '0';
  } catch {
    return '0';
  }
}

function getCachedAvatarFile(steamid: string): { path: string; contentType: string } | null {
  const exts: Array<[string, string]> = [
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.png', 'image/png'],
    ['.webp', 'image/webp'],
  ];
  for (const [ext, contentType] of exts) {
    const filePath = path.join(AVATARS_DIR, `${steamid}${ext}`);
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      if (stat.size > 100) {
        return { path: filePath, contentType };
      }
    }
  }
  return null;
}

function detectImageExtAndMime(contentTypeHeader: string | null, url: string): {
  ext: string;
  contentType: string;
} {
  const ct = (contentTypeHeader || '').toLowerCase();
  if (ct.includes('png') || /\.png($|\?)/i.test(url)) {
    return { ext: '.png', contentType: 'image/png' };
  }
  if (ct.includes('webp') || /\.webp($|\?)/i.test(url)) {
    return { ext: '.webp', contentType: 'image/webp' };
  }
  return { ext: '.jpg', contentType: 'image/jpeg' };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildFallbackSvg(playerName: string, side: TeamSide | string): Buffer {
  const trimmed = (playerName || '?').trim();
  const stripped = trimmed.replace(/^[\p{M}\p{Z}\p{P}\p{S}]+/u, '');
  const initial = Array.from(stripped || trimmed)[0]?.toUpperCase() || '?';
  const isT = side === 't';
  const c1 = isT ? '#E6A832' : '#5B9BD5';
  const c2 = isT ? '#7C4A0E' : '#1E3A5F';
  const bg = isT ? '#1F1810' : '#101824';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="184" height="184" viewBox="0 0 184 184">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c1}" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="${c2}" stop-opacity="0.9"/>
    </linearGradient>
  </defs>
  <rect width="184" height="184" fill="${bg}"/>
  <rect width="184" height="184" fill="url(#g)"/>
  <rect x="6" y="6" width="172" height="172" rx="14" fill="none" stroke="${c1}" stroke-opacity="0.35" stroke-width="2"/>
  <text x="92" y="108" text-anchor="middle" font-family="Inter, Segoe UI, sans-serif" font-size="76" font-weight="700" fill="#F8FAFC">${escapeXml(initial)}</text>
</svg>`;
  return Buffer.from(svg, 'utf-8');
}

async function downloadAndCacheImage(steamid: string, imageUrl: string): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  try {
    const res = await smartGet(imageUrl, 8000);
    if (res.status < 200 || res.status >= 300) return null;
    const buffer = res.body;
    if (buffer.length < 150) return null;

    const { ext, contentType } = detectImageExtAndMime(res.contentType, imageUrl);
    ensureDataDirs();
    fs.writeFileSync(path.join(AVATARS_DIR, `${steamid}${ext}`), buffer);
    return { buffer, contentType };
  } catch {
    return null;
  }
}

async function resolveAvatar(
  steamid: string,
  playerName: string,
  side: TeamSide | string
): Promise<AvatarResult> {
  if (!isValidSteamId64(steamid)) {
    return {
      buffer: buildFallbackSvg(playerName, side),
      contentType: 'image/svg+xml',
      source: 'fallback_svg',
    };
  }

  // 1. 本地应用缓存
  const cached = getCachedAvatarFile(steamid);
  if (cached) {
    return {
      buffer: fs.readFileSync(cached.path),
      contentType: cached.contentType,
      source: 'cache',
    };
  }

  // 2. Steam 客户端本机头像缓存
  const env = detectEnvironment();
  if (env.avatarCacheFound) {
    for (const ext of ['.png', '.jpg']) {
      const localPath = path.join(env.avatarCacheDir, `${steamid}${ext}`);
      if (fs.existsSync(localPath)) {
        try {
          const buf = fs.readFileSync(localPath);
          if (buf.length > 150) {
            ensureDataDirs();
            fs.writeFileSync(path.join(AVATARS_DIR, `${steamid}${ext}`), buf);
            return {
              buffer: buf,
              contentType: ext === '.png' ? 'image/png' : 'image/jpeg',
              source: 'steam_local',
            };
          }
        } catch {
          // continue to remote
        }
      }
    }
  }

  // 检查短期负缓存（避免频繁重试被限流的账号）
  const retryAfter = negativeCache.get(steamid) || 0;
  if (Date.now() < retryAfter) {
    return {
      buffer: buildFallbackSvg(playerName, side),
      contentType: 'image/svg+xml',
      source: 'fallback_svg',
    };
  }

  // 3. 免 Key Steam miniprofile 接口
  try {
    await throttleSteamRequest();
    const accountId = steamId64ToAccountId(steamid);
    const res = await smartGet(
      `https://steamcommunity.com/miniprofile/${accountId}/json`,
      7000
    );
    if (res.status >= 200 && res.status < 300) {
      const data = JSON.parse(res.body.toString('utf-8')) as { avatar_url?: string };
      if (data.avatar_url && data.avatar_url.startsWith('http')) {
        const downloaded = await downloadAndCacheImage(steamid, data.avatar_url);
        if (downloaded) {
          negativeCache.delete(steamid);
          return { ...downloaded, source: 'miniprofile' };
        }
      }
    }
  } catch {
    // fallback to Steam Web API if configured
  }

  // 4. 可选 Steam Web API
  if (env.config.steamApiKey) {
    try {
      await throttleSteamRequest();
      const apiUrl = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/?key=${encodeURIComponent(
        env.config.steamApiKey
      )}&steamids=${steamid}`;
      const res = await smartGet(apiUrl, 7000);
      if (res.status >= 200 && res.status < 300) {
        const data = JSON.parse(res.body.toString('utf-8')) as {
          response?: { players?: Array<{ avatarfull?: string; avatarmedium?: string }> };
        };
        const imgUrl =
          data.response?.players?.[0]?.avatarfull || data.response?.players?.[0]?.avatarmedium;
        if (imgUrl) {
          const downloaded = await downloadAndCacheImage(steamid, imgUrl);
          if (downloaded) {
            negativeCache.delete(steamid);
            return { ...downloaded, source: 'steam_api' };
          }
        }
      }
    } catch {
      // fall through to SVG
    }
  }

  // 5. 兜底 SVG（不落盘缓存，方便网络恢复后重试）
  negativeCache.set(steamid, Date.now() + NEGATIVE_TTL_MS);
  return {
    buffer: buildFallbackSvg(playerName, side),
    contentType: 'image/svg+xml',
    source: 'fallback_svg',
  };
}

export function getPlayerAvatar(
  steamid: string,
  playerName = '?',
  side: TeamSide | string = 'ct'
): Promise<AvatarResult> {
  const existing = inFlight.get(steamid);
  if (existing) return existing;

  const task = resolveAvatar(steamid, playerName, side).finally(() => {
    inFlight.delete(steamid);
  });
  inFlight.set(steamid, task);
  return task;
}
