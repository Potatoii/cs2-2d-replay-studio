import type { ExportJobStatus, ReplayDefaultsConfig, VideoEncoder } from './types';

const REPLAY_DEFAULTS_KEY = 'cs2_2d_replay_defaults_v1';

export const DEFAULT_REPLAY_DEFAULTS: ReplayDefaultsConfig = {
  defaultDualLayerMode: 'auto',
  showAvatarsOnMap: true,
  showNames: true,
  showWeapons: true,
  showTracers: true,
  showKillFeed: true,
  skipFreezeTime: true,
  iconScale: 1,
};

export function loadReplayDefaults(): ReplayDefaultsConfig {
  try {
    const raw = localStorage.getItem(REPLAY_DEFAULTS_KEY);
    if (!raw) return { ...DEFAULT_REPLAY_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<ReplayDefaultsConfig>;
    return { ...DEFAULT_REPLAY_DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULT_REPLAY_DEFAULTS };
  }
}

export function saveReplayDefaults(defaults: ReplayDefaultsConfig): void {
  try {
    localStorage.setItem(REPLAY_DEFAULTS_KEY, JSON.stringify(defaults));
  } catch {
    // ignore storage errors
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

const MAP_LABELS: Record<string, string> = {
  de_dust2: 'Dust II (炙热沙城 II)',
  de_mirage: 'Mirage (荒漠迷城)',
  de_inferno: 'Inferno (炼狱小镇)',
  de_nuke: 'Nuke (核子危机)',
  de_overpass: 'Overpass (死亡游乐园)',
  de_ancient: 'Ancient (远古遗迹)',
  de_anubis: 'Anubis (阿努比斯)',
  de_vertigo: 'Vertigo (陨落大厦)',
  de_train: 'Train (列车停放站)',
  de_cache: 'Cache (死城之谜)',
  de_cbble: 'Cobblestone (古堡激战)',
  de_cobblestone: 'Cobblestone (古堡激战)',
  de_tuscan: 'Tuscan (托斯卡纳)',
  de_canals: 'Canals (运河水城)',
  de_thera: 'Thera (锡拉岛)',
  de_mills: 'Mills (风车镇)',
  de_basalt: 'Basalt (玄武岩)',
  de_edin: 'Edin (爱丁堡)',
  de_jura: 'Jura (汝拉城堡)',
  de_grail: 'Grail (圣杯城堡)',
  de_palais: 'Palais (巴黎大皇宫)',
  de_whistle: 'Whistle (蒸汽站台)',
  de_dogtown: 'Dogtown (狗镇)',
  de_brewery: 'Brewery (酿酒厂)',
  de_memento: 'Memento (纪念花园)',
  de_assembly: 'Assembly (装配车间)',
  cs_office: 'Office (办公室)',
  cs_italy: 'Italy (意大利小镇)',
  cs_agency: 'Agency (办公大楼)',
  de_shoots: 'Shoots (山林小寨)',
  ar_shoots: 'Shoots (山林小寨)',
  de_baggage: 'Baggage (行李仓库)',
  ar_baggage: 'Baggage (行李仓库)',
  ar_pool_day: 'Pool Day (泳池日)',
};

export function formatMapName(mapName: string): string {
  const key = (mapName || '').toLowerCase();
  return MAP_LABELS[key] || mapName;
}

export function encoderLabel(enc: VideoEncoder | 'auto'): string {
  switch (enc) {
    case 'h264_nvenc':
      return 'NVIDIA NVENC (硬件加速)';
    case 'h264_amf':
      return 'AMD AMF (硬件加速)';
    case 'h264_qsv':
      return 'Intel QuickSync (硬件加速)';
    case 'libx264':
      return 'CPU x264 (软件编码)';
    default:
      return '自动选择最佳编码器';
  }
}

export function isJobActive(status: ExportJobStatus): boolean {
  return [
    'queued',
    'preparing',
    'launching_cs2',
    'loading_demo',
    'locking_pov',
    'recording',
    'encoding',
  ].includes(status);
}

export function jobStatusLabel(status: ExportJobStatus): string {
  switch (status) {
    case 'queued':
      return '排队中';
    case 'preparing':
      return '准备中';
    case 'launching_cs2':
      return '启动 CS2';
    case 'loading_demo':
      return '载入 Demo';
    case 'locking_pov':
      return '锁定视角';
    case 'recording':
      return '录制中';
    case 'encoding':
      return '封包合成';
    case 'completed':
      return '已完成';
    case 'failed':
      return '失败';
    case 'cancelled':
      return '已取消';
  }
}
