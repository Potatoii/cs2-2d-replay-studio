import fs from 'fs';
import path from 'path';
import { RADARS_DIR, ensureDataDirs } from '../config';
import type { MapRadarMeta } from '../types';
import { smartGet } from './httpClient';

interface BuiltinMapConfig {
  displayName: string;
  posX: number;
  posY: number;
  scale: number;
  radarFile: string;
  lowerRadarFile?: string;
  lowerAltitudeMax?: number;
}

const RAW_BASE = 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars';
const AVAILABLE_JSON_URL =
  'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/data/available.json';

// 内置官方竞技图精确参数（来自 Valve overview / MurkyYT/cs2-map-icons）
const BUILTIN_MAPS: Record<string, BuiltinMapConfig> = {
  de_dust2: {
    displayName: 'Dust II',
    posX: -2476,
    posY: 3239,
    scale: 4.4,
    radarFile: 'de_dust2_radar_psd.png',
  },
  de_mirage: {
    displayName: 'Mirage',
    posX: -3230,
    posY: 1713,
    scale: 5.0,
    radarFile: 'de_mirage_radar_psd.png',
  },
  de_inferno: {
    displayName: 'Inferno',
    posX: -2087,
    posY: 3870,
    scale: 4.9,
    radarFile: 'de_inferno_radar_psd.png',
  },
  de_nuke: {
    displayName: 'Nuke',
    posX: -3453,
    posY: 2887,
    scale: 7.0,
    radarFile: 'de_nuke_radar_psd.png',
    lowerRadarFile: 'de_nuke_lower_radar_psd.png',
    lowerAltitudeMax: -495,
  },
  de_overpass: {
    displayName: 'Overpass',
    posX: -4831,
    posY: 1781,
    scale: 5.2,
    radarFile: 'de_overpass_radar_psd.png',
  },
  de_ancient: {
    displayName: 'Ancient',
    posX: -2953,
    posY: 2164,
    scale: 5.0,
    radarFile: 'de_ancient_radar_psd.png',
  },
  de_anubis: {
    displayName: 'Anubis',
    posX: -2796,
    posY: 3328,
    scale: 5.22,
    radarFile: 'de_anubis_radar_psd.png',
  },
  de_vertigo: {
    displayName: 'Vertigo',
    posX: -3168,
    posY: 1762,
    scale: 4.0,
    radarFile: 'de_vertigo_radar_psd.png',
    lowerRadarFile: 'de_vertigo_lower_radar_psd.png',
    lowerAltitudeMax: 11700,
  },
  de_train: {
    displayName: 'Train',
    posX: -2308,
    posY: 2078,
    scale: 4.082077,
    radarFile: 'de_train_radar_psd.png',
    lowerRadarFile: 'de_train_lower_radar_psd.png',
    lowerAltitudeMax: -50,
  },
};

interface AvailableJson {
  maps?: Record<
    string,
    {
      display_name?: string;
      radar_paths?: string[];
      radar_info?: {
        pos_x?: number;
        pos_y?: number;
        scale?: number;
        verticalsections?: {
          lower?: { AltitudeMax?: number };
        };
      };
    }
  >;
}

let cachedCatalog: AvailableJson | null = null;
const inFlightDownloads = new Map<string, Promise<Buffer | null>>();

function safeMapKey(mapName: string): string {
  return mapName.toLowerCase().replace(/[^a-z0-9_]/g, '');
}

async function fetchCatalog(): Promise<AvailableJson | null> {
  if (cachedCatalog) return cachedCatalog;
  ensureDataDirs();
  const localCache = path.join(RADARS_DIR, '_available.json');
  if (fs.existsSync(localCache)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(localCache, 'utf-8')) as AvailableJson;
      if (parsed.maps) {
        cachedCatalog = parsed;
        return parsed;
      }
    } catch {
      // ignore corrupted cache
    }
  }
  try {
    const res = await smartGet(AVAILABLE_JSON_URL, 10_000);
    if (res.status >= 200 && res.status < 300) {
      const parsed = JSON.parse(res.body.toString('utf-8')) as AvailableJson;
      if (parsed.maps) {
        fs.writeFileSync(localCache, res.body);
        cachedCatalog = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore remote fetch error
  }
  return null;
}

export async function getMapMeta(rawMapName: string): Promise<MapRadarMeta> {
  const key = safeMapKey(rawMapName);
  const builtin = BUILTIN_MAPS[key];
  if (builtin) {
    return {
      mapName: key,
      displayName: builtin.displayName,
      posX: builtin.posX,
      posY: builtin.posY,
      scale: builtin.scale,
      hasLowerLayer: Boolean(builtin.lowerRadarFile),
      lowerAltitudeMax: builtin.lowerAltitudeMax,
      radarUrl: `/api/maps/${key}/radar?layer=default`,
      lowerRadarUrl: builtin.lowerRadarFile
        ? `/api/maps/${key}/radar?layer=lower`
        : undefined,
    };
  }

  // 非内置地图尝试从 MurkyYT 索引目录动态查找
  const catalog = await fetchCatalog();
  const entry = catalog?.maps?.[key];
  if (entry?.radar_info && typeof entry.radar_info.pos_x === 'number') {
    const hasLower = Boolean(
      entry.radar_paths?.some((p) => p.includes('_lower_radar'))
    );
    return {
      mapName: key,
      displayName: entry.display_name || rawMapName,
      posX: entry.radar_info.pos_x,
      posY: entry.radar_info.pos_y ?? 0,
      scale: entry.radar_info.scale ?? 5,
      hasLowerLayer: hasLower,
      lowerAltitudeMax: entry.radar_info.verticalsections?.lower?.AltitudeMax,
      radarUrl: `/api/maps/${key}/radar?layer=default`,
      lowerRadarUrl: hasLower ? `/api/maps/${key}/radar?layer=lower` : undefined,
    };
  }

  // 兜底默认值
  return {
    mapName: key || rawMapName,
    displayName: rawMapName,
    posX: -2500,
    posY: 2500,
    scale: 5.0,
    hasLowerLayer: false,
    radarUrl: `/api/maps/${key || 'unknown'}/radar?layer=default`,
  };
}

async function resolveRemoteRadarUrl(
  key: string,
  layer: 'default' | 'lower'
): Promise<string | null> {
  const builtin = BUILTIN_MAPS[key];
  if (builtin) {
    const file = layer === 'lower' ? builtin.lowerRadarFile : builtin.radarFile;
    return file ? `${RAW_BASE}/${file}` : null;
  }

  const catalog = await fetchCatalog();
  const paths = catalog?.maps?.[key]?.radar_paths || [];
  if (layer === 'lower') {
    return paths.find((p) => p.includes('_lower_radar')) || null;
  }
  return paths.find((p) => !p.includes('_lower_radar')) || paths[0] || null;
}

function isValidPng(buf: Buffer): boolean {
  return (
    buf.length > 1000 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getMapRadarImage(
  rawMapName: string,
  layer: 'default' | 'lower' = 'default'
): Promise<Buffer | null> {
  ensureDataDirs();
  const key = safeMapKey(rawMapName);
  if (!key) return null;

  const fileName = layer === 'lower' ? `${key}_lower.png` : `${key}.png`;
  const localPath = path.join(RADARS_DIR, fileName);
  if (fs.existsSync(localPath)) {
    try {
      const buf = fs.readFileSync(localPath);
      if (isValidPng(buf)) {
        return buf;
      }
      fs.unlinkSync(localPath);
    } catch {
      // ignore corrupted file read
    }
  }

  const dedupeKey = `${key}:${layer}`;
  const existing = inFlightDownloads.get(dedupeKey);
  if (existing) return existing;

  const promise = (async (): Promise<Buffer | null> => {
    const remoteUrl = await resolveRemoteRadarUrl(key, layer);
    if (!remoteUrl) return null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await smartGet(remoteUrl, 20_000);
        if (res.status >= 200 && res.status < 300 && isValidPng(res.body)) {
          const tmpPath = `${localPath}.tmp`;
          fs.writeFileSync(tmpPath, res.body);
          fs.renameSync(tmpPath, localPath);
          return res.body;
        }
      } catch {
        // retry after brief delay
      }
      if (attempt < 3) await sleep(600);
    }
    return null;
  })().finally(() => {
    inFlightDownloads.delete(dedupeKey);
  });

  inFlightDownloads.set(dedupeKey, promise);
  return promise;
}

export async function prewarmMapRadars(rawMapName: string): Promise<void> {
  const meta = await getMapMeta(rawMapName);
  const tasks: Array<Promise<Buffer | null>> = [getMapRadarImage(meta.mapName, 'default')];
  if (meta.hasLowerLayer) {
    tasks.push(getMapRadarImage(meta.mapName, 'lower'));
  }
  await Promise.allSettled(tasks);
}
