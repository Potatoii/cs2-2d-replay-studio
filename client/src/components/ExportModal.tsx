import { useMemo, useState } from 'react';
import { X, Video, AlertTriangle, HardDrive, Clock, Sparkles } from 'lucide-react';
import type {
  EnvStatus,
  ExportRequest,
  ParsedDemo,
  PlayerSummary,
  RecordEngine,
  VideoEncoder,
} from '../types';
import { encoderLabel, formatDuration, formatMapName } from '../utils';

interface ExportModalProps {
  demo: ParsedDemo;
  player: PlayerSummary;
  env: EnvStatus | null;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (req: ExportRequest) => void;
}

export function ExportModal({
  demo,
  player,
  env,
  submitting,
  onClose,
  onConfirm,
}: ExportModalProps) {
  const maxRounds = Math.max(1, demo.totalRounds || demo.rounds.length || 24);
  const [mode, setMode] = useState<'full' | 'range'>('full');
  const [startRound, setStartRound] = useState(1);
  const [endRound, setEndRound] = useState(maxRounds);
  const [resolution, setResolution] = useState('1920x1080');
  const [fps, setFps] = useState(60);
  const [quality, setQuality] = useState<'high' | 'balanced' | 'compact'>('balanced');
  const [encoder, setEncoder] = useState<VideoEncoder | 'auto'>(
    env?.config.defaultEncoder || 'auto'
  );
  const [engine, setEngine] = useState<RecordEngine>(
    env?.config.defaultEngine || 'cs2_ffmpeg'
  );
  const [audioDevice, setAudioDevice] = useState(env?.config.defaultAudioDevice || '');
  const [showXray, setShowXray] = useState(false);
  const [cleanHud, setCleanHud] = useState(false);

  const estimatedSeconds = useMemo(() => {
    if (mode === 'full') return demo.durationSeconds;
    const picked = demo.rounds.filter(
      (r) => r.roundNumber >= startRound && r.roundNumber <= endRound
    );
    if (picked.length > 0) {
      return picked.reduce((acc, r) => acc + (r.durationSeconds || 95), 0);
    }
    return Math.max(1, endRound - startRound + 1) * 95;
  }, [demo, mode, startRound, endRound]);

  const estimatedSizeGB = useMemo(() => {
    // 经验码率估算 (Mbps): high ~12, balanced ~7, compact ~4
    const mbps = quality === 'high' ? 12 : quality === 'compact' ? 4 : 7;
    const resFactor = resolution === '1280x720' ? 0.55 : 1;
    const fpsFactor = fps === 30 ? 0.65 : 1;
    const gb = (estimatedSeconds * mbps * resFactor * fpsFactor) / 8 / 1024;
    return Math.max(0.05, gb);
  }, [estimatedSeconds, quality, resolution, fps]);

  const envReady = Boolean(env?.cs2Found && env?.ffmpegFound);
  const isCt = player.initialSide === 'ct';

  const handleSubmit = () => {
    const [w, h] = resolution.split('x').map(Number);
    onConfirm({
      demoId: demo.id,
      playerSteamId: player.steamid,
      mode,
      startRound: mode === 'range' ? startRound : 1,
      endRound: mode === 'range' ? endRound : maxRounds,
      width: w || 1920,
      height: h || 1080,
      fps,
      encoder,
      engine,
      audioDevice,
      showXray,
      cleanHud,
      quality,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="tactical-card flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
        {/* 头部 */}
        <div
          className={`flex items-center justify-between border-b px-6 py-4 ${
            isCt
              ? 'border-[#5B9BD5]/25 bg-[#5B9BD5]/10'
              : 'border-[#E6A832]/25 bg-[#E6A832]/10'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <img
              src={player.avatarUrl}
              alt={player.name}
              className={`h-12 w-12 rounded-xl object-cover ring-2 ${
                isCt ? 'ring-[#5B9BD5]/50' : 'ring-[#E6A832]/50'
              }`}
            />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold text-white">{player.name}</h2>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    isCt
                      ? 'bg-[#5B9BD5]/25 text-[#86bced]'
                      : 'bg-[#E6A832]/25 text-[#f3c364]'
                  }`}
                >
                  {isCt ? 'CT 阵营' : 'T 阵营'}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {formatMapName(demo.mapName)} · 第一视角录像导出配置
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 配置表单 */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {!envReady && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-bold">录制环境尚未就绪</div>
                <p className="mt-0.5 text-amber-200/80">
                  {!env?.cs2Found && '未检测到 cs2.exe 路径；'}
                  {!env?.ffmpegFound && '未检测到 ffmpeg 路径；'}
                  请先点击右上角「设置」完成路径配置后再开始导出。
                </p>
              </div>
            </div>
          )}

          {/* 录制范围 */}
          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-300">
              导出范围
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('full')}
                className={`rounded-xl border px-4 py-3 text-left transition ${
                  mode === 'full'
                    ? 'border-[#5B9BD5] bg-[#5B9BD5]/15 text-white'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-sm font-bold">整场第一视角录像</div>
                <div className="mt-0.5 text-xs opacity-75">
                  第 1 回合 – 第 {maxRounds} 回合（完整）
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMode('range')}
                className={`rounded-xl border px-4 py-3 text-left transition ${
                  mode === 'range'
                    ? 'border-[#5B9BD5] bg-[#5B9BD5]/15 text-white'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-sm font-bold">自定义回合范围</div>
                <div className="mt-0.5 text-xs opacity-75">
                  可先试录 1~2 回合验证效果
                </div>
              </button>
            </div>

            {mode === 'range' && (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-sm">
                <span className="text-xs text-slate-400">起始回合</span>
                <input
                  type="number"
                  min={1}
                  max={endRound}
                  value={startRound}
                  onChange={(e) =>
                    setStartRound(Math.max(1, Math.min(endRound, Number(e.target.value) || 1)))
                  }
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-center font-mono text-white"
                />
                <span className="text-slate-500">至</span>
                <span className="text-xs text-slate-400">结束回合</span>
                <input
                  type="number"
                  min={startRound}
                  max={maxRounds}
                  value={endRound}
                  onChange={(e) =>
                    setEndRound(
                      Math.max(startRound, Math.min(maxRounds, Number(e.target.value) || maxRounds))
                    )
                  }
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-center font-mono text-white"
                />
                <span className="text-xs text-slate-500">/ {maxRounds}</span>
              </div>
            )}
          </div>

          {/* 录制引擎 */}
          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-300">
              录制引擎
            </label>
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value as RecordEngine)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#5B9BD5]"
            >
              <option value="cs2_ffmpeg">
                CS2 + GSI 视角闭环 + FFmpeg 实时硬件编码（推荐，整场省盘）
              </option>
              <option value="cs2_startmovie">
                CS2 原生 startmovie 序列帧 + FFmpeg 合成（极高画质，占用大量磁盘）
              </option>
              <option value="hlae" disabled={!env?.hlaeFound}>
                HLAE mirv_streams 离线直出 FFmpeg{' '}
                {env?.hlaeFound ? '（已检测到 HLAE）' : '（未检测到 HLAE.exe）'}
              </option>
            </select>
          </div>

          {/* 视频参数网格 */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                分辨率
              </label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value="1920x1080">1920 × 1080 (1080p)</option>
                <option value="1280x720">1280 × 720 (720p)</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                帧率
              </label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value={60}>60 FPS</option>
                <option value={30}>30 FPS</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                画质档位
              </label>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as 'high' | 'balanced' | 'compact')}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value="high">高画质（文件较大）</option>
                <option value="balanced">均衡（推荐）</option>
                <option value="compact">紧凑（省空间）</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                视频编码器
              </label>
              <select
                value={encoder}
                onChange={(e) => setEncoder(e.target.value as VideoEncoder | 'auto')}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value="auto">
                  自动（推荐 {env ? encoderLabel(env.recommendedEncoder) : 'NVENC'}）
                </option>
                {(env?.availableEncoders || ['libx264']).map((enc) => (
                  <option key={enc} value={enc}>
                    {encoderLabel(enc)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                音频输入设备（可选）
              </label>
              <select
                value={audioDevice}
                onChange={(e) => setAudioDevice(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value="">静音录制（默认，无需立体声混音）</option>
                {(env?.audioDevices || []).map((dev) => (
                  <option key={dev} value={dev}>
                    {dev}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 游戏画面开关 */}
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={showXray}
                onChange={(e) => setShowXray(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-[#5B9BD5]"
              />
              <span>开启 X-Ray 人物透视描边</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={cleanHud}
                onChange={(e) => setCleanHud(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-[#5B9BD5]"
              />
              <span>纯净 HUD（仅保留击杀提示）</span>
            </label>
          </div>

          {/* 预估信息条 */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#5B9BD5]" />
              预计录制时长：<strong>{formatDuration(estimatedSeconds)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5 text-[#E6A832]" />
              预估 MP4 大小：<strong>~{estimatedSizeGB.toFixed(2)} GB</strong>
            </span>
            {engine === 'cs2_ffmpeg' && (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
                实时录制请保持 CS2 窗口勿最小化
              </span>
            )}
          </div>
        </div>

        {/* 底部操作按钮 */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-800 bg-slate-950/60 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!envReady || submitting}
            onClick={handleSubmit}
            className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
              isCt
                ? 'bg-[#5B9BD5] text-slate-950 hover:bg-[#70ace2]'
                : 'bg-[#E6A832] text-slate-950 hover:bg-[#f0b94b]'
            }`}
          >
            <Video className="h-4 w-4" />
            <span>{submitting ? '正在启动任务...' : '开始导出第一视角录像'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
