import { useEffect, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Save,
  Trash2,
  HardDrive,
  Sliders,
  UserCircle2,
  Loader2,
} from 'lucide-react';
import { clearCache, fetchCacheStats } from '../api';
import type {
  CacheStats,
  EnvConfig,
  EnvStatus,
  ReplayDefaultsConfig,
} from '../types';
import {
  formatBytes,
  loadReplayDefaults,
  saveReplayDefaults,
} from '../utils';

interface SettingsModalProps {
  env: EnvStatus;
  onClose: () => void;
  onSaveEnv: (config: Partial<EnvConfig>) => Promise<void>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export function SettingsModal({
  env,
  onClose,
  onSaveEnv,
  onNotify,
}: SettingsModalProps) {
  const [steamApiKey, setSteamApiKey] = useState(env.config.steamApiKey || '');
  const [defaults, setDefaults] = useState<ReplayDefaultsConfig>(() =>
    loadReplayDefaults()
  );
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [clearing, setClearing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetchCacheStats()
      .then(setCache)
      .catch(() => {
        // ignore
      });
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      saveReplayDefaults(defaults);
      if (steamApiKey.trim() !== (env.config.steamApiKey || '')) {
        await onSaveEnv({ steamApiKey });
      } else {
        onNotify('ok', '2D 回放设置已保存');
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async (
    target: 'avatars' | 'radars' | 'replays' | 'all',
    label: string
  ) => {
    setClearing(target);
    try {
      const updated = await clearCache(target);
      setCache(updated);
      onNotify('ok', `已清理${label}`);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : '清理缓存失败');
    } finally {
      setClearing(null);
    }
  };

  const cacheRows: Array<{
    key: 'replays' | 'radars' | 'avatars';
    label: string;
    desc: string;
  }> = [
    {
      key: 'replays',
      label: '2D 回放数据缓存',
      desc: '清理后再次打开同一 Demo 会重新解析（约 3–10 秒）',
    },
    {
      key: 'radars',
      label: '地图雷达底图缓存',
      desc: '清理后打开对应地图时会自动重新下载缓存',
    },
    {
      key: 'avatars',
      label: 'Steam 头像缓存',
      desc: '清理后重新打开比赛会自动刷新最新玩家头像',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="tactical-card flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-white">2D 回放设置</h2>
            <p className="text-xs text-slate-400">
              纯网页端解析回放，无需配置 CS2 / FFmpeg / HLAE
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* 1. 2D 回放默认偏好 */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Sliders className="h-3.5 w-3.5 text-[#5B9BD5]" />
              <span>默认回放偏好</span>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-200">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-300">双层地图默认视图（Nuke / Vertigo / Train）</span>
                <select
                  value={defaults.defaultDualLayerMode}
                  onChange={(e) =>
                    setDefaults((d) => ({
                      ...d,
                      defaultDualLayerMode: e.target.value as ReplayDefaultsConfig['defaultDualLayerMode'],
                    }))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="auto">自动切换楼层</option>
                  <option value="split">默认上下分屏</option>
                  <option value="default">仅上层</option>
                  <option value="lower">仅下层</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-800/80 pt-3">
                {(
                  [
                    ['showAvatarsOnMap', '雷达显示玩家头像'],
                    ['showNames', '显示玩家名字'],
                    ['showWeapons', '头顶显示武器图标'],
                    ['showTracers', '显示开火弹道射线'],
                    ['showKillFeed', '显示右上角击杀播报'],
                    ['skipFreezeTime', '切回合跳过冻结时间'],
                  ] as Array<[keyof ReplayDefaultsConfig, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center justify-between gap-2 text-slate-300"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(defaults[key])}
                      onChange={(e) =>
                        setDefaults((d) => ({ ...d, [key]: e.target.checked }))
                      }
                      className="accent-[#5B9BD5]"
                    />
                  </label>
                ))}
              </div>

              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>雷达默认图标大小</span>
                  <span className="font-mono text-slate-200">
                    {Math.round(defaults.iconScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.05}
                  value={defaults.iconScale}
                  onChange={(e) =>
                    setDefaults((d) => ({ ...d, iconScale: Number(e.target.value) }))
                  }
                  className="w-full accent-[#5B9BD5]"
                />
              </div>
            </div>
          </section>

          {/* 2. Steam 头像配置 */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <UserCircle2 className="h-3.5 w-3.5 text-[#E6A832]" />
              <span>Steam 头像配置</span>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Steam 本地头像缓存</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    env.avatarCacheFound
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                      : 'bg-slate-800 text-slate-400 ring-1 ring-slate-700'
                  }`}
                >
                  {env.avatarCacheFound ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {env.avatarCacheFound ? '已就绪' : '未检测到（自动走在线接口）'}
                </span>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-300">
                  Steam Web API Key（可选，默认已免 Key 拉取）
                </label>
                <input
                  type="password"
                  value={steamApiKey}
                  onChange={(e) => setSteamApiKey(e.target.value)}
                  placeholder="仅当社区免 Key 头像接口被限流时作为备选"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600"
                />
              </div>
            </div>
          </section>

          {/* 3. 本地缓存管理 */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
                <span>本地缓存管理</span>
              </div>
              {cache && (
                <button
                  type="button"
                  disabled={Boolean(clearing)}
                  onClick={() => void handleClear('all', '全部缓存')}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/15 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  一键清空
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60">
              {cacheRows.map((row) => {
                const stat = cache?.[row.key];
                return (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-200">{row.label}</span>
                        {stat && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                            {stat.count} 个文件 · {formatBytes(stat.bytes)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{row.desc}</p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(clearing) || !stat || stat.count === 0}
                      onClick={() => void handleClear(row.key, row.label)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 ring-1 ring-slate-700 transition hover:bg-slate-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {clearing === row.key ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                      清理
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-800 bg-slate-950/60 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B9BD5] px-5 py-2 text-sm font-bold text-slate-950 hover:bg-[#70ace2] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
}
