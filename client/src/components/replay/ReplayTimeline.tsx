import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  BarChart3,
  Settings2,
  Pencil,
  Eye,
  Skull,
  Bomb,
  Wrench,
  Clock,
  Eraser,
} from 'lucide-react';
import type {
  PovFilter,
  ReplayData,
  ReplayRoundData,
  ReplaySettings,
} from '../../types';
import { formatClock, shortWeaponName, teamColor } from './replayMath';

interface ReplayTimelineProps {
  replay: ReplayData;
  roundIdx: number;
  round: ReplayRoundData;
  currentTick: number;
  playing: boolean;
  speed: number;
  povFilter: PovFilter;
  drawMode: boolean;
  settings: ReplaySettings;
  onSelectRound: (idx: number) => void;
  onSeekTick: (tick: number) => void;
  onTogglePlay: () => void;
  onSelectSpeed: (speed: number) => void;
  onChangePov: (pov: PovFilter) => void;
  onToggleDraw: () => void;
  onClearDraw: () => void;
  onOpenStats: () => void;
  onToggleSettings: () => void;
}

interface TimelineCluster {
  pct: number;
  tick: number;
  items: Array<{
    tick: number;
    label: string;
    teamNum: number;
    color: string;
    kind: 'kill' | 'smoke' | 'fire' | 'flash' | 'he' | 'decoy';
  }>;
}

function buildWinIcon(round: ReplayRoundData) {
  const c = round.winner === 'ct' ? 'text-[#5B9BD5]' : 'text-[#E6A832]';
  switch (round.reason) {
    case 'bomb_defused':
      return <Wrench className={`h-3 w-3 ${c}`} />;
    case 'bomb_exploded':
      return <Bomb className={`h-3 w-3 ${c}`} />;
    case 'target_saved':
      return <Clock className={`h-3 w-3 ${c}`} />;
    default:
      return <Skull className={`h-3 w-3 ${c}`} />;
  }
}

const SPEED_OPTIONS = [0.25, 0.5, 1, 2, 4, 8];

export const ReplayTimeline = memo(function ReplayTimeline({
  replay,
  roundIdx,
  round,
  currentTick,
  playing,
  speed,
  povFilter,
  drawMode,
  settings,
  onSelectRound,
  onSeekTick,
  onTogglePlay,
  onSelectSpeed,
  onChangePov,
  onToggleDraw,
  onClearDraw,
  onOpenStats,
  onToggleSettings,
}: ReplayTimelineProps) {
  const [hoverInfo, setHoverInfo] = useState<TimelineCluster | null>(null);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const speedMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!speedMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (speedMenuRef.current && !speedMenuRef.current.contains(e.target as Node)) {
        setSpeedMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [speedMenuOpen]);

  const tickStart = round.startTick;
  const tickEnd = Math.max(tickStart + 64, round.displayEndTick);
  const span = tickEnd - tickStart;
  const progressPct = Math.max(0, Math.min(100, ((currentTick - tickStart) / span) * 100));

  const toPct = (tick: number) => Math.max(0, Math.min(100, ((tick - tickStart) / span) * 100));

  // 下包到回合结束的红色时间段
  const bombSpan = useMemo(() => {
    if (!settings.showC4OnTimeline) return null;
    const planted = round.bombs.find((b) => b.type === 'planted');
    if (!planted) return null;
    const endEvt = round.bombs.find(
      (b) => b.tick > planted.tick && (b.type === 'defused' || b.type === 'exploded')
    );
    const endT = endEvt ? endEvt.tick : round.endTick;
    return { left: toPct(planted.tick), width: Math.max(1, toPct(endT) - toPct(planted.tick)) };
  }, [round, settings.showC4OnTimeline, tickStart, span]);

  // 上轨：击杀事件聚类
  const killClusters = useMemo(() => {
    if (!settings.showKillsOnTimeline) return [];
    const groups: TimelineCluster[] = [];
    for (const k of round.kills) {
      const pct = toPct(k.tick);
      const aName = k.attackerIdx >= 0 ? replay.players[k.attackerIdx]?.name || '?' : '环境';
      const vName = replay.players[k.victimIdx]?.name || '?';
      const sec = formatClock(Math.max(0, (k.tick - round.freezeEndTick) / replay.tickrate));
      const item = {
        tick: k.tick,
        label: `${aName} [${shortWeaponName(k.weapon)}${k.headshot ? ' HS' : ''}] ${vName} · ${sec}`,
        teamNum: k.attackerTeam,
        color: teamColor(k.attackerTeam),
        kind: 'kill' as const,
      };
      const prev = groups[groups.length - 1];
      if (prev && Math.abs(prev.pct - pct) < 2.2) {
        prev.items.push(item);
      } else {
        groups.push({ pct, tick: k.tick, items: [item] });
      }
    }
    return groups;
  }, [round, replay, settings.showKillsOnTimeline, tickStart, span]);

  // 下轨：道具事件
  const utilMarkers = useMemo(() => {
    const out: TimelineCluster[] = [];
    if (settings.showSmokeOnTimeline) {
      for (const s of round.smokes) {
        out.push({
          pct: toPct(s.startTick),
          tick: s.startTick,
          items: [
            {
              tick: s.startTick,
              label: `烟雾弹 · ${replay.players[s.throwerIdx]?.name || '?'}`,
              teamNum: s.throwerTeam,
              color: '#cbd5e1',
              kind: 'smoke',
            },
          ],
        });
      }
    }
    if (settings.showFireOnTimeline) {
      for (const f of round.infernos) {
        out.push({
          pct: toPct(f.startTick),
          tick: f.startTick,
          items: [
            {
              tick: f.startTick,
              label: `燃烧弹 · ${replay.players[f.throwerIdx]?.name || '?'}`,
              teamNum: f.throwerTeam,
              color: '#fb923c',
              kind: 'fire',
            },
          ],
        });
      }
    }
    for (const d of round.detonates) {
      if (d.type === 'flash' && !settings.showFlashOnTimeline) continue;
      if (d.type === 'he' && !settings.showHeOnTimeline) continue;
      out.push({
        pct: toPct(d.tick),
        tick: d.tick,
        items: [
          {
            tick: d.tick,
            label: `${d.type === 'flash' ? '闪光弹' : '高爆雷'} · ${replay.players[d.throwerIdx]?.name || '?'}`,
            teamNum: d.throwerTeam,
            color: d.type === 'flash' ? '#fde047' : '#f87171',
            kind: d.type,
          },
        ],
      });
    }
    for (const gt of round.grenadeTracks) {
      if (gt.type !== 'decoy' || gt.points.length === 0) continue;
      const startTick = gt.points[0][0];
      out.push({
        pct: toPct(startTick),
        tick: startTick,
        items: [
          {
            tick: startTick,
            label: `诱饵弹 · ${replay.players[gt.throwerIdx]?.name || '?'}`,
            teamNum: gt.throwerTeam,
            color: '#c4b5fd',
            kind: 'decoy',
          },
        ],
      });
    }
    return out;
  }, [round, replay, settings, tickStart, span]);

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekTick(Math.round(tickStart + ratio * span));
  };

  return (
    <div className="z-20 shrink-0 border-t border-slate-800/90 bg-[#0b0f18]/95 px-4 pb-3 pt-2">
      {/* 回合选择条 */}
      <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1">
        {replay.rounds.map((r, idx) => {
          const active = idx === roundIdx;
          const isHalfDivider = r.roundNumber === 13;
          return (
            <div key={r.roundNumber} className="flex shrink-0 items-center">
              {isHalfDivider && <div className="mx-1.5 h-8 w-px bg-slate-600/80" />}
              <button
                type="button"
                onClick={() => onSelectRound(idx)}
                className={`flex min-w-[38px] flex-col items-center rounded-lg border px-1.5 py-1 transition ${
                  active
                    ? 'border-white/70 bg-slate-800 text-white shadow'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
                title={`第 ${r.roundNumber} 回合 (${r.scoreCtAfter}:${r.scoreTAfter})`}
              >
                <div className="flex items-center gap-0.5">
                  <span className="font-mono text-[11px] font-bold">{r.roundNumber}</span>
                  {buildWinIcon(r)}
                </div>
                <span className="text-[9px] font-medium text-slate-500">
                  {r.buyTypeCt === 'P' ? 'P' : `${r.buyTypeCt[0]}/${r.buyTypeT[0]}`}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* 播放控制与双轨时间轴 */}
      <div className="flex flex-wrap items-center gap-3">
        {/* 左侧播放按钮 */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSeekTick(Math.max(tickStart, currentTick - replay.tickrate * 5))}
            className="rounded-lg bg-slate-800/90 p-2 text-slate-300 ring-1 ring-slate-700 transition hover:bg-slate-700 hover:text-white"
            title="快退 5 秒 (A)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#5B9BD5] text-slate-950 transition hover:bg-[#70ace2]"
            title="播放 / 暂停 (Space)"
          >
            {playing ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSeekTick(Math.min(tickEnd, currentTick + replay.tickrate * 5))}
            className="rounded-lg bg-slate-800/90 p-2 text-slate-300 ring-1 ring-slate-700 transition hover:bg-slate-700 hover:text-white"
            title="快进 5 秒 (D)"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <div ref={speedMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSpeedMenuOpen((open) => !open)}
              className={`min-w-[50px] rounded-lg px-2 py-1.5 font-mono text-xs font-bold ring-1 transition ${
                speedMenuOpen
                  ? 'bg-[#5B9BD5]/25 text-white ring-[#5B9BD5]'
                  : 'bg-slate-800/90 text-slate-200 ring-slate-700 hover:bg-slate-700'
              }`}
              title="选择播放倍速 (Q/W/E)"
            >
              {speed}x
            </button>
            {speedMenuOpen && (
              <div className="absolute bottom-full left-1/2 z-30 mb-2 flex w-20 -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-slate-950/95 p-1 shadow-2xl backdrop-blur-md">
                {[...SPEED_OPTIONS].reverse().map((opt) => {
                  const active = opt === speed;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        onSelectSpeed(opt);
                        setSpeedMenuOpen(false);
                      }}
                      className={`rounded-lg px-2 py-1.5 text-center font-mono text-xs font-bold transition ${
                        active
                          ? 'bg-[#5B9BD5] text-slate-950'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {opt}x
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 中间双轨事件时间轴 */}
        <div className="relative min-w-[200px] flex-1 py-1">
          {hoverInfo && (
            <div
              className="pointer-events-none absolute bottom-full z-30 mb-2 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-950/95 px-2.5 py-1.5 text-[11px] text-slate-200 shadow-2xl"
              style={{ left: `${Math.max(10, Math.min(90, hoverInfo.pct))}%` }}
            >
              {hoverInfo.items.slice(0, 5).map((it, i) => (
                <div key={i} className="flex items-center gap-1.5 whitespace-nowrap font-mono">
                  <span style={{ color: it.color }}>●</span>
                  {it.kind !== 'kill' && (
                    <span
                      className="rounded px-1 text-[9px] font-bold text-slate-950"
                      style={{ backgroundColor: teamColor(it.teamNum) }}
                    >
                      {it.teamNum === 3 ? 'CT' : 'T'}
                    </span>
                  )}
                  <span>{it.label}</span>
                </div>
              ))}
              {hoverInfo.items.length > 5 && (
                <div className="text-[10px] text-slate-500">
                  还有 {hoverInfo.items.length - 5} 个事件...
                </div>
              )}
            </div>
          )}

          {/* 上轨：击杀与 C4 阶段 */}
          <div className="relative mb-1 h-4 w-full">
            {bombSpan && (
              <div
                className="absolute bottom-0.5 h-1.5 rounded-full bg-red-500/80"
                style={{ left: `${bombSpan.left}%`, width: `${bombSpan.width}%` }}
              />
            )}
            {killClusters.map((cl, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSeekTick(cl.tick)}
                onMouseEnter={() => setHoverInfo(cl)}
                onMouseLeave={() => setHoverInfo(null)}
                className="absolute top-0 flex -translate-x-1/2 items-center gap-0.5 rounded-full px-1 py-0.5 text-[9px] font-bold text-white transition hover:scale-125"
                style={{
                  left: `${cl.pct}%`,
                  backgroundColor: cl.items[0].color,
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
                {cl.items.length > 1 && <span>+{cl.items.length}</span>}
              </button>
            ))}
          </div>

          {/* 进度条本体 */}
          <div
            onClick={handleTrackClick}
            className="relative h-2.5 w-full cursor-pointer overflow-hidden rounded-full bg-slate-800"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#5B9BD5] to-[#E6A832]"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* 下轨：道具标记（上方道具色圆点 + 下方投掷阵营色条） */}
          <div className="relative mt-1 h-4 w-full">
            {utilMarkers.map((um, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSeekTick(um.tick)}
                onMouseEnter={() => setHoverInfo(um)}
                onMouseLeave={() => setHoverInfo(null)}
                className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-[2px] transition hover:scale-125"
                style={{ left: `${um.pct}%` }}
              >
                <span
                  className="h-2 w-2 rounded-full ring-1 ring-slate-950"
                  style={{ backgroundColor: um.items[0].color }}
                />
                <span
                  className="h-[3px] w-2.5 rounded-full"
                  style={{ backgroundColor: teamColor(um.items[0].teamNum) }}
                />
              </button>
            ))}
          </div>
        </div>

        {/* 右侧工具栏 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-lg bg-slate-800/90 px-2 py-1 ring-1 ring-slate-700">
            <Eye className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={povFilter}
              onChange={(e) => onChangePov(e.target.value as PovFilter)}
              className="bg-transparent text-xs font-medium text-slate-200 outline-none"
            >
              <option value="both" className="bg-slate-900">
                双方视角
              </option>
              <option value="ct" className="bg-slate-900">
                仅看 CT
              </option>
              <option value="t" className="bg-slate-900">
                仅看 T
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={onToggleDraw}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 transition ${
              drawMode
                ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/50'
                : 'bg-slate-800/90 text-slate-300 ring-slate-700 hover:bg-slate-700'
            }`}
            title="战术画笔 (H) · 右键撤销"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">画笔</span>
          </button>

          {drawMode && (
            <button
              type="button"
              onClick={onClearDraw}
              className="rounded-lg bg-slate-800/90 p-1.5 text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700"
              title="清空画笔"
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenStats}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
            title="赛后统计数据"
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#E6A832]" />
            <span className="hidden sm:inline">战绩表</span>
          </button>

          <button
            type="button"
            onClick={onToggleSettings}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
            title="显示与快捷键设置"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">设置</span>
          </button>
        </div>
      </div>
    </div>
  );
});
