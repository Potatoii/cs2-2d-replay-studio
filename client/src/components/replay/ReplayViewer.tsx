import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Layers,
  X,
  Focus,
  Bomb,
  Skull,
  Keyboard,
  Wrench,
} from 'lucide-react';
import type { PovFilter, ReplayData, ReplaySettings } from '../../types';
import { formatMapName, loadReplayDefaults } from '../../utils';
import { MatchStatsModal } from './MatchStatsModal';
import { RadarCanvas } from './RadarCanvas';
import { ReplayTimeline } from './ReplayTimeline';
import { TeamSidebar } from './TeamSidebar';
import { WeaponIcon } from './WeaponIcons';
import {
  CS2_ROUND_TIME_SEC,
  formatClock,
  getActiveBombAction,
  getBombState,
  interpolatePlayers,
  shortWeaponName,
  winReasonLabel,
} from './replayMath';

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

const DEFAULT_SETTINGS: ReplaySettings = {
  showNames: true,
  showWeapons: true,
  showKillFeed: true,
  showTracers: true,
  showAvatarsOnMap: true,
  dynamicFraming: false,
  followFocused: false,
  skipFreezeTime: true,
  swapTeams: false,
  iconScale: 1,
  showKillsOnTimeline: true,
  showC4OnTimeline: true,
  showSmokeOnTimeline: true,
  showFireOnTimeline: true,
  showFlashOnTimeline: true,
  showHeOnTimeline: true,
};

const DRAW_COLORS = ['#ef4444', '#facc15', '#38bdf8', '#22c55e', '#ffffff'];

interface ReplayViewerProps {
  replay: ReplayData;
  initialFocusSteamId?: string | null;
  onBack: () => void;
}

export function ReplayViewer({
  replay,
  initialFocusSteamId,
  onBack,
}: ReplayViewerProps) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [povFilter, setPovFilter] = useState<PovFilter>('both');
  const [savedDefaults] = useState(() => loadReplayDefaults());
  const [settings, setSettings] = useState<ReplaySettings>(() => ({
    ...DEFAULT_SETTINGS,
    showNames: savedDefaults.showNames,
    showWeapons: savedDefaults.showWeapons,
    showKillFeed: savedDefaults.showKillFeed,
    showTracers: savedDefaults.showTracers,
    showAvatarsOnMap: savedDefaults.showAvatarsOnMap,
    skipFreezeTime: savedDefaults.skipFreezeTime,
    iconScale: savedDefaults.iconScale,
  }));
  const [showSettings, setShowSettings] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [clearDrawSignal, setClearDrawSignal] = useState(0);
  const [manualLayer, setManualLayer] = useState<'auto' | 'default' | 'lower' | 'split'>(
    () => (replay.mapMeta.hasLowerLayer ? savedDefaults.defaultDualLayerMode : 'auto')
  );

  const initialFocusIdx = useMemo(() => {
    if (!initialFocusSteamId) return null;
    const found = replay.players.find((p) => p.steamid === initialFocusSteamId);
    return found ? found.idx : null;
  }, [replay.players, initialFocusSteamId]);

  const [focusedPlayerIdx, setFocusedPlayerIdx] = useState<number | null>(initialFocusIdx);

  const round = replay.rounds[roundIdx] || replay.rounds[0];
  const initialTick = round
    ? settings.skipFreezeTime
      ? round.freezeEndTick
      : round.startTick
    : 0;
  const [currentTick, setCurrentTick] = useState(initialTick);

  const tickRef = useRef(initialTick);
  tickRef.current = currentTick;
  const tickListenersRef = useRef<Set<(tick: number) => void>>(new Set());
  const lastHudSyncRef = useRef(0);

  const subscribeTick = useCallback((listener: (tick: number) => void) => {
    tickListenersRef.current.add(listener);
    return () => {
      tickListenersRef.current.delete(listener);
    };
  }, []);

  const emitTick = useCallback((next: number, forceHud = false) => {
    tickRef.current = next;
    for (const listener of tickListenersRef.current) {
      listener(next);
    }
    const now = performance.now();
    if (forceHud || now - lastHudSyncRef.current >= 100) {
      lastHudSyncRef.current = now;
      setCurrentTick(next);
    }
  }, []);

  const goToRound = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(replay.rounds.length - 1, idx));
      setRoundIdx(clamped);
      const r = replay.rounds[clamped];
      const nextTick = settings.skipFreezeTime ? r.freezeEndTick : r.startTick;
      emitTick(nextTick, true);
    },
    [replay.rounds, settings.skipFreezeTime, emitTick]
  );

  // 60 FPS 主动画循环（Canvas 直绘 60fps，React HUD 节流 ~10Hz 更新）
  useEffect(() => {
    if (!playing || !round) return;
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const next = tickRef.current + dt * replay.tickrate * speed;

      if (next >= round.displayEndTick) {
        if (roundIdx + 1 < replay.rounds.length) {
          goToRound(roundIdx + 1);
        } else {
          emitTick(round.displayEndTick, true);
          setPlaying(false);
        }
        return;
      }

      emitTick(next, false);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speed, roundIdx, round, replay.tickrate, replay.rounds.length, goToRound, emitTick]);

  // 当前插值后的 10 名玩家
  const livePlayers = useMemo(() => {
    if (!round) return [];
    return interpolatePlayers(round, currentTick);
  }, [round, currentTick]);

  // 按当前回合的实际 CT/T 阵营分组，同时保证侧边栏战队名和比分精准对应
  const ctPlayers = useMemo(
    () => livePlayers.filter((p) => p.teamNum === 3).sort((a, b) => a.idx - b.idx),
    [livePlayers]
  );
  const tPlayers = useMemo(
    () => livePlayers.filter((p) => p.teamNum === 2).sort((a, b) => a.idx - b.idx),
    [livePlayers]
  );

  const bombState = useMemo(() => {
    if (!round) return { status: 'unknown' as const, carrierIdx: -1, x: 0, y: 0, z: 0 };
    return getBombState(round, livePlayers, currentTick, replay.tickrate);
  }, [round, livePlayers, currentTick, replay.tickrate]);

  const activeBombAction = useMemo(() => {
    if (!round) return null;
    return getActiveBombAction(round, currentTick, replay.tickrate);
  }, [round, currentTick, replay.tickrate]);

  // 计算顶部倒计时
  const timerInfo = useMemo(() => {
    if (!round) return { text: '1:55', isBomb: false, isFreeze: false };
    if (bombState.status === 'planted') {
      return {
        text: formatClock(bombState.remainingSec ?? 0),
        isBomb: true,
        isFreeze: false,
      };
    }
    if (currentTick < round.freezeEndTick) {
      const rem = (round.freezeEndTick - currentTick) / replay.tickrate;
      return { text: `冻结 ${formatClock(rem)}`, isBomb: false, isFreeze: true };
    }
    const elapsed = (currentTick - round.freezeEndTick) / replay.tickrate;
    const rem = Math.max(0, CS2_ROUND_TIME_SEC - elapsed);
    return { text: formatClock(rem), isBomb: false, isFreeze: false };
  }, [round, bombState, currentTick, replay.tickrate]);

  // 实时击杀播报（近 6 秒最多 5 条）
  const recentKills = useMemo(() => {
    if (!round || !settings.showKillFeed) return [];
    const windowTicks = replay.tickrate * 7;
    return round.kills
      .filter((k) => k.tick <= currentTick && currentTick - k.tick <= windowTicks)
      .slice(-5);
  }, [round, currentTick, replay.tickrate, settings.showKillFeed]);

  // 确定当前显示的地图楼层（Nuke / Vertigo / Train）
  const activeLayer: 'default' | 'lower' = useMemo(() => {
    if (!replay.mapMeta.hasLowerLayer) return 'default';
    if (manualLayer === 'default' || manualLayer === 'lower') return manualLayer;
    if (focusedPlayerIdx !== null && typeof replay.mapMeta.lowerAltitudeMax === 'number') {
      const fp = livePlayers.find((p) => p.idx === focusedPlayerIdx);
      if (fp) return fp.z < replay.mapMeta.lowerAltitudeMax ? 'lower' : 'default';
    }
    return 'default';
  }, [replay.mapMeta, manualLayer, focusedPlayerIdx, livePlayers]);

  // 全局键盘快捷键
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        emitTick(tickRef.current, true);
        setPlaying((p) => !p);
      } else if (key === 'q') {
        setSpeed((cur) => {
          const i = SPEEDS.indexOf(cur);
          return SPEEDS[Math.max(0, i - 1)];
        });
      } else if (key === 'w') {
        setSpeed(1);
      } else if (key === 'e') {
        setSpeed((cur) => {
          const i = SPEEDS.indexOf(cur);
          return SPEEDS[Math.min(SPEEDS.length - 1, i + 1)];
        });
      } else if (key === 'a') {
        emitTick(Math.max(round.startTick, tickRef.current - replay.tickrate * 5), true);
      } else if (key === 'd') {
        emitTick(Math.min(round.displayEndTick, tickRef.current + replay.tickrate * 5), true);
      } else if (key === 'z') {
        goToRound(roundIdx - 1);
      } else if (key === 'x') {
        goToRound(roundIdx);
      } else if (key === 'c') {
        goToRound(roundIdx + 1);
      } else if (key === 'h') {
        setDrawMode((d) => !d);
      } else if (e.key === 'Escape') {
        if (showStats) setShowStats(false);
        else if (showSettings) setShowSettings(false);
        else if (focusedPlayerIdx !== null) setFocusedPlayerIdx(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [round, roundIdx, replay.tickrate, goToRound, emitTick, showStats, showSettings, focusedPlayerIdx]);

  if (!round) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0b0e14] text-slate-300">
        <div className="text-base font-medium">该 Demo 未解析出有效回合数据</div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 ring-1 ring-slate-700 transition hover:bg-slate-700"
        >
          <ArrowLeft className="h-4 w-4" />
          返回战绩概览
        </button>
      </div>
    );
  }

  const ctTeamName = round.ctIsInitialCt ? replay.teamNames.ct : replay.teamNames.t;
  const tTeamName = round.ctIsInitialCt ? replay.teamNames.t : replay.teamNames.ct;
  const ctScoreLive = round.ctIsInitialCt
    ? currentTick >= round.endTick
      ? round.scoreCtAfter
      : round.scoreCtBefore
    : currentTick >= round.endTick
      ? round.scoreTAfter
      : round.scoreTBefore;
  const tScoreLive = round.ctIsInitialCt
    ? currentTick >= round.endTick
      ? round.scoreTAfter
      : round.scoreTBefore
    : currentTick >= round.endTick
      ? round.scoreCtAfter
      : round.scoreCtBefore;

  const focusedInfo =
    focusedPlayerIdx !== null ? replay.players[focusedPlayerIdx] : null;
  const focusedLive =
    focusedPlayerIdx !== null ? livePlayers.find((p) => p.idx === focusedPlayerIdx) : null;

  const leftSidebar = settings.swapTeams ? (
    <TeamSidebar
      side="t"
      teamName={tTeamName}
      score={tScoreLive}
      replay={replay}
      round={round}
      currentTick={currentTick}
      activeBombAction={activeBombAction}
      players={tPlayers}
      hiddenEnemy={povFilter === 'ct'}
      focusedPlayerIdx={focusedPlayerIdx}
      onSelectPlayer={(idx) => setFocusedPlayerIdx((cur) => (cur === idx ? null : idx))}
    />
  ) : (
    <TeamSidebar
      side="ct"
      teamName={ctTeamName}
      score={ctScoreLive}
      replay={replay}
      round={round}
      currentTick={currentTick}
      activeBombAction={activeBombAction}
      players={ctPlayers}
      hiddenEnemy={povFilter === 't'}
      focusedPlayerIdx={focusedPlayerIdx}
      onSelectPlayer={(idx) => setFocusedPlayerIdx((cur) => (cur === idx ? null : idx))}
    />
  );

  const rightSidebar = settings.swapTeams ? (
    <TeamSidebar
      side="ct"
      teamName={ctTeamName}
      score={ctScoreLive}
      replay={replay}
      round={round}
      currentTick={currentTick}
      activeBombAction={activeBombAction}
      players={ctPlayers}
      hiddenEnemy={povFilter === 't'}
      focusedPlayerIdx={focusedPlayerIdx}
      onSelectPlayer={(idx) => setFocusedPlayerIdx((cur) => (cur === idx ? null : idx))}
    />
  ) : (
    <TeamSidebar
      side="t"
      teamName={tTeamName}
      score={tScoreLive}
      replay={replay}
      round={round}
      currentTick={currentTick}
      activeBombAction={activeBombAction}
      players={tPlayers}
      hiddenEnemy={povFilter === 'ct'}
      focusedPlayerIdx={focusedPlayerIdx}
      onSelectPlayer={(idx) => setFocusedPlayerIdx((cur) => (cur === idx ? null : idx))}
    />
  );

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#0a0e16]">
      {/* 顶部 HUD */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-800/80 bg-[#0b0f18]/95 px-4">
        {/* 左：返回 + 地图信息 */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">返回</span>
          </button>
          <div className="hidden items-center gap-2 md:flex">
            <Crosshair className="h-4 w-4 text-[#5B9BD5]" />
            <span className="text-sm font-extrabold text-white">
              {formatMapName(replay.mapName)}
            </span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
              R{round.roundNumber}/{replay.rounds.length}
            </span>
          </div>
        </div>

        {/* 中：回合倒计时 / C4 倒计时 + 聚焦胶囊 */}
        <div className="flex items-center gap-2.5">
          <div
            className={`flex items-center gap-2 rounded-xl px-4 py-1.5 font-mono text-base font-extrabold ring-1 transition ${
              timerInfo.isBomb
                ? 'animate-pulse bg-red-600/90 text-white ring-red-400'
                : timerInfo.isFreeze
                  ? 'bg-sky-500/20 text-sky-200 ring-sky-500/40'
                  : 'bg-slate-900 text-white ring-slate-700'
            }`}
          >
            {timerInfo.isBomb && <Bomb className="h-4 w-4" />}
            <span>{timerInfo.text}</span>
          </div>

          {replay.mapMeta.hasLowerLayer && (
            <div className="flex items-center gap-0.5 rounded-lg bg-slate-900/90 p-0.5 ring-1 ring-slate-700/80">
              <Layers className="mx-1.5 h-3.5 w-3.5 shrink-0 text-[#5B9BD5]" />
              {(
                [
                  ['auto', '自动'],
                  ['default', '上层'],
                  ['lower', '下层'],
                  ['split', '上下分屏'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setManualLayer(val)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                    manualLayer === val
                      ? 'bg-[#5B9BD5] text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 右：聚焦控制 */}
        <div className="flex items-center gap-2">
          {focusedInfo ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 py-1 pl-1.5 pr-2">
              <img
                src={focusedInfo.avatarUrl}
                alt={focusedInfo.name}
                className="h-6 w-6 rounded-md object-cover"
              />
              <span className="max-w-[90px] truncate text-xs font-bold text-white">
                {focusedInfo.name}
              </span>
              {focusedLive && (
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({ ...s, followFocused: !s.followFocused }))
                  }
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                    settings.followFocused
                      ? 'bg-[#5B9BD5] text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                  title="镜头跟随该玩家"
                >
                  <Focus className="inline h-3 w-3" /> 跟随
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setFocusedPlayerIdx(null);
                  setSettings((s) => ({ ...s, followFocused: false }));
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                title="取消聚焦"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <span className="hidden text-xs text-slate-400 lg:inline">
              点击玩家卡片或雷达图标即可聚焦视角
            </span>
          )}
        </div>
      </header>

      {/* 主体：左队 + 雷达画布 + 右队 */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {leftSidebar}

        <div className="relative min-w-0 flex-1">
          {manualLayer === 'split' && replay.mapMeta.hasLowerLayer ? (
            <div className="grid h-full w-full grid-cols-2 gap-px bg-slate-800/90">
              <RadarCanvas
                replay={replay}
                round={round}
                currentTick={currentTick}
                tickRef={tickRef}
                subscribeTick={subscribeTick}
                activeBombAction={activeBombAction}
                players={livePlayers}
                playing={playing}
                drawMode={drawMode}
                drawColor={drawColor}
                clearDrawSignal={clearDrawSignal}
                activeLayer="default"
                strictLayerFilter={true}
                layerBadge="上层 · UPPER"
                povFilter={povFilter}
                focusedPlayerIdx={focusedPlayerIdx}
                settings={settings}
                onTogglePlay={() => {
                  emitTick(tickRef.current, true);
                  setPlaying((p) => !p);
                }}
                onSelectPlayer={(idx) => setFocusedPlayerIdx(idx)}
              />
              <RadarCanvas
                replay={replay}
                round={round}
                currentTick={currentTick}
                tickRef={tickRef}
                subscribeTick={subscribeTick}
                activeBombAction={activeBombAction}
                players={livePlayers}
                playing={playing}
                drawMode={drawMode}
                drawColor={drawColor}
                clearDrawSignal={clearDrawSignal}
                activeLayer="lower"
                strictLayerFilter={true}
                hidePauseOverlay={true}
                layerBadge="下层 · LOWER"
                povFilter={povFilter}
                focusedPlayerIdx={focusedPlayerIdx}
                settings={settings}
                onTogglePlay={() => {
                  emitTick(tickRef.current, true);
                  setPlaying((p) => !p);
                }}
                onSelectPlayer={(idx) => setFocusedPlayerIdx(idx)}
              />
            </div>
          ) : (
            <RadarCanvas
              replay={replay}
              round={round}
              currentTick={currentTick}
              tickRef={tickRef}
              subscribeTick={subscribeTick}
              activeBombAction={activeBombAction}
              players={livePlayers}
              playing={playing}
              drawMode={drawMode}
              drawColor={drawColor}
              clearDrawSignal={clearDrawSignal}
              activeLayer={activeLayer}
              povFilter={povFilter}
              focusedPlayerIdx={focusedPlayerIdx}
              settings={settings}
              onTogglePlay={() => {
                emitTick(tickRef.current, true);
                setPlaying((p) => !p);
              }}
              onSelectPlayer={(idx) => setFocusedPlayerIdx(idx)}
            />
          )}

          {/* 顶部赛事风格 下包 / 拆包实时进度条浮窗 */}
          {activeBombAction && (
            <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-72 -translate-x-1/2 overflow-hidden rounded-xl border border-slate-700/90 bg-slate-950/95 shadow-2xl">
              {(() => {
                const actor = replay.players[activeBombAction.playerIdx];
                const isPlant = activeBombAction.type === 'plant';
                return (
                  <div className="p-2.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        {actor && (
                          <img
                            src={actor.avatarUrl}
                            alt={actor.name}
                            className="h-5 w-5 rounded object-cover"
                          />
                        )}
                        <span className="truncate font-bold text-white">
                          {actor?.name || '未知玩家'}
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            isPlant
                              ? 'bg-orange-500/20 text-orange-300'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {isPlant ? (
                            <>
                              <Bomb className="h-3 w-3" /> 正在下包
                            </>
                          ) : (
                            <>
                              <Wrench className="h-3 w-3" /> 正在拆包
                              {activeBombAction.hasKit ? ' 5s' : ' 10s'}
                            </>
                          )}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono font-extrabold text-white">
                        {activeBombAction.remainingSec.toFixed(1)}s
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-75 ${
                          isPlant
                            ? 'bg-gradient-to-r from-orange-500 to-red-500'
                            : 'bg-gradient-to-r from-sky-500 to-cyan-300'
                        }`}
                        style={{ width: `${Math.round(activeBombAction.progress * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* 右上角实时击杀播报 Kill Feed */}
          {settings.showKillFeed && recentKills.length > 0 && (
            <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-col items-end gap-1.5">
              {recentKills.map((k, i) => {
                const aName =
                  k.attackerIdx >= 0 ? replay.players[k.attackerIdx]?.name || '?' : '环境';
                const vName = replay.players[k.victimIdx]?.name || '?';
                const involvesFocused =
                  focusedPlayerIdx !== null &&
                  (k.attackerIdx === focusedPlayerIdx || k.victimIdx === focusedPlayerIdx);
                return (
                  <div
                    key={`${k.tick}-${i}`}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                      involvesFocused
                        ? 'border-white/60 bg-slate-950/95 shadow-lg'
                        : 'border-slate-700/70 bg-slate-950/90'
                    }`}
                  >
                    <span
                      className={`font-sans font-bold ${
                        k.attackerTeam === 3 ? 'text-[#7bb6eb]' : 'text-[#f2be57]'
                      }`}
                    >
                      {aName}
                    </span>
                    <span className="inline-flex items-center text-slate-100" title={shortWeaponName(k.weapon)}>
                      <WeaponIcon weapon={k.weapon} className="h-3.5 w-8" />
                    </span>
                    {k.headshot && <Skull className="h-3 w-3 text-rose-400" />}
                    {k.throughSmoke && (
                      <span className="rounded bg-slate-700 px-1 text-[9px] text-slate-200">
                        烟
                      </span>
                    )}
                    <span
                      className={`font-sans font-bold ${
                        k.victimTeam === 3 ? 'text-[#7bb6eb]' : 'text-[#f2be57]'
                      }`}
                    >
                      {vName}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* 回合结束横幅 */}
          {currentTick >= round.endTick && round.winner && (
            <div className="pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-xl border border-slate-700/80 bg-slate-950/85 px-5 py-2 text-center shadow-2xl backdrop-blur-md">
              <div
                className={`text-sm font-extrabold ${
                  round.winner === 'ct' ? 'text-[#5B9BD5]' : 'text-[#E6A832]'
                }`}
              >
                {round.winner === 'ct' ? `${ctTeamName} (CT)` : `${tTeamName} (T)`} 赢得第{' '}
                {round.roundNumber} 回合
              </div>
              <div className="text-[11px] text-slate-400">{winReasonLabel(round.reason)}</div>
            </div>
          )}

          {/* 画笔颜色选择器 */}
          {drawMode && (
            <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/95 px-3 py-1.5">
              <span className="text-[11px] font-medium text-slate-300">画笔（右键撤销）</span>
              {DRAW_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDrawColor(c)}
                  className={`h-5 w-5 rounded-full border-2 transition ${
                    drawColor === c ? 'scale-110 border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          )}

          {/* 显示与快捷键设置浮层 */}
          {showSettings && (
            <div className="tactical-card absolute bottom-3 right-3 z-20 w-72 rounded-2xl p-4 text-xs">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-bold text-white">回放显示设置</span>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-2 text-slate-300">
                {(
                  [
                    ['showAvatarsOnMap', '雷达显示玩家 Steam 头像'],
                    ['showNames', '显示玩家名字'],
                    ['showWeapons', '显示当前手持武器'],
                    ['showTracers', '显示开火弹道射线'],
                    ['showKillFeed', '显示右上角击杀播报'],
                    ['dynamicFraming', '动态镜头自动缩放'],
                    ['followFocused', '跟随已聚焦玩家'],
                    ['skipFreezeTime', '切回合跳过冻结时间'],
                    ['swapTeams', '交换左右队伍栏'],
                  ] as Array<[keyof ReplaySettings, string]>
                ).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center justify-between">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings[key])}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="accent-[#5B9BD5]"
                    />
                  </label>
                ))}

                <div className="pt-1">
                  <div className="mb-1 flex justify-between text-slate-400">
                    <span>图标大小</span>
                    <span className="font-mono">{Math.round(settings.iconScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.4}
                    step={0.05}
                    value={settings.iconScale}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, iconScale: Number(e.target.value) }))
                    }
                    className="w-full accent-[#5B9BD5]"
                  />
                </div>

                <div className="border-t border-slate-800 pt-2.5">
                  <div className="mb-1.5 flex items-center gap-1 font-semibold text-slate-300">
                    <Keyboard className="h-3.5 w-3.5 text-[#5B9BD5]" />
                    <span>快捷键</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-[10px] text-slate-400">
                    <span>Space: 播放/暂停</span>
                    <span>Q/W/E: 减速/1x/加速</span>
                    <span>A/D: 快退/快进 5s</span>
                    <span>Z/X/C: 上/重播/下回合</span>
                    <span>H: 画笔模式</span>
                    <span>双击: 复位视角</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {rightSidebar}
      </div>

      {/* 底部回合条与时间轴 */}
      <ReplayTimeline
        replay={replay}
        roundIdx={roundIdx}
        round={round}
        currentTick={currentTick}
        playing={playing}
        speed={speed}
        povFilter={povFilter}
        drawMode={drawMode}
        settings={settings}
        onSelectRound={goToRound}
        onSeekTick={(t) => emitTick(t, true)}
        onTogglePlay={() => {
          emitTick(tickRef.current, true);
          setPlaying((p) => !p);
        }}
        onSelectSpeed={setSpeed}
        onChangePov={setPovFilter}
        onToggleDraw={() => setDrawMode((d) => !d)}
        onClearDraw={() => setClearDrawSignal((n) => n + 1)}
        onOpenStats={() => setShowStats(true)}
        onToggleSettings={() => setShowSettings((s) => !s)}
      />

      {showStats && <MatchStatsModal replay={replay} onClose={() => setShowStats(false)} />}
    </div>
  );
}
