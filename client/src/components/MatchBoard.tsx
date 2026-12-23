import { ArrowLeft, Shield, Flame, Clock, Layers, MapPin, Server, Play, Loader2 } from 'lucide-react';
import type { ParsedDemo, PlayerSummary } from '../types';
import { formatBytes, formatDuration, formatMapName } from '../utils';
import { PlayerCard } from './PlayerCard';

interface MatchBoardProps {
  demo: ParsedDemo;
  loadingReplay: boolean;
  loadingPlayerName: string | null;
  onBackToImport: () => void;
  onOpenFullReplay: () => void;
  onSelectPlayer: (player: PlayerSummary) => void;
}

export function MatchBoard({
  demo,
  loadingReplay,
  loadingPlayerName,
  onBackToImport,
  onOpenFullReplay,
  onSelectPlayer,
}: MatchBoardProps) {
  return (
    <div className="space-y-6">
      {/* 比赛总览横幅 */}
      <section className="tactical-card relative overflow-hidden rounded-2xl p-6">
        <div className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-[#5B9BD5]/12 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-1/3 bg-gradient-to-l from-[#E6A832]/12 to-transparent" />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <button
              onClick={onBackToImport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 ring-1 ring-slate-700/70 transition hover:bg-slate-700/80 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              切换 / 导入其他 Demo
            </button>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-1.5 text-2xl font-extrabold tracking-tight text-white">
                <MapPin className="h-5 w-5 text-[#5B9BD5]" />
                <span>{formatMapName(demo.mapName)}</span>
              </div>
              <span className="rounded-md bg-slate-800/90 px-2 py-0.5 font-mono text-xs text-slate-300 ring-1 ring-slate-700/80">
                {demo.tickrate} tick
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3.5 w-3.5" />
                共 {demo.totalRounds} 回合
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                整场时长 {formatDuration(demo.durationSeconds)}
              </span>
              <span className="font-mono">{formatBytes(demo.fileSize)}</span>
              {demo.serverName && (
                <span className="inline-flex items-center gap-1">
                  <Server className="h-3.5 w-3.5" />
                  {demo.serverName}
                </span>
              )}
            </div>
          </div>

          {/* 比分牌 + 主回放按钮 */}
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center justify-center gap-5 rounded-2xl border border-slate-700/60 bg-slate-950/60 px-6 py-3.5 backdrop-blur-sm">
              <div className="text-right">
                <div className="text-xs font-bold uppercase tracking-wider text-[#5B9BD5]">
                  {demo.teamNames.ct}
                </div>
                <div className="text-[11px] text-slate-500">初始 CT 阵营</div>
              </div>
              <div className="flex items-baseline gap-2.5 font-mono text-4xl font-extrabold">
                <span className="text-[#5B9BD5]">{demo.scores.ct}</span>
                <span className="text-2xl text-slate-600">:</span>
                <span className="text-[#E6A832]">{demo.scores.t}</span>
              </div>
              <div className="text-left">
                <div className="text-xs font-bold uppercase tracking-wider text-[#E6A832]">
                  {demo.teamNames.t}
                </div>
                <div className="text-[11px] text-slate-500">初始 T 阵营</div>
              </div>
            </div>

            <button
              type="button"
              disabled={loadingReplay}
              onClick={onOpenFullReplay}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#5B9BD5] to-[#7bb6eb] px-6 py-4 text-sm font-extrabold text-slate-950 shadow-xl shadow-[#5B9BD5]/20 transition hover:brightness-110 disabled:opacity-60"
            >
              {loadingReplay ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>正在加载回放...</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  <span>进入 2D 战术回放</span>
                </>
              )}
            </button>
          </div>
        </div>

        <p className="relative mt-4 border-t border-slate-800/80 pt-3 text-xs text-slate-400">
          {loadingReplay ? (
            <span className="text-[#86bced]">
              正在提取整场 2D 回放帧数据、道具轨迹与官方雷达底图
              {loadingPlayerName ? `（完成后自动聚焦 ${loadingPlayerName}）` : ''}，首次解析约需 3–6 秒...
            </span>
          ) : (
            <>
              无需启动 CS2 游戏！点击右侧 <strong className="text-slate-200">「进入 2D 战术回放」</strong> 观看整场雷达复盘，或点击任意玩家卡片直接以 <strong className="text-slate-200">该玩家聚焦视角</strong> 打开回放。
            </>
          )}
        </p>
      </section>

      {/* 双阵营玩家列表 */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* CT 阵营 */}
        <section className="tactical-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#5B9BD5]/25 bg-[#5B9BD5]/10 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#5B9BD5]/20 ring-1 ring-[#5B9BD5]/40">
                <Shield className="h-4 w-4 text-[#7bb6eb]" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  反恐精英 · {demo.teamNames.ct}
                </h2>
                <p className="text-[11px] text-[#8fc1ee]/80">
                  Counter-Terrorists · 初始防守方
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-[#5B9BD5]/20 px-2.5 py-1 font-mono text-sm font-extrabold text-[#86bced]">
              {demo.scores.ct} 胜
            </span>
          </div>
          <div className="space-y-2.5 p-4">
            {demo.teams.ct.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">未解析到该阵营玩家</p>
            ) : (
              demo.teams.ct.map((player) => (
                <PlayerCard
                  key={player.steamid}
                  player={player}
                  side="ct"
                  onClick={onSelectPlayer}
                />
              ))
            )}
          </div>
        </section>

        {/* T 阵营 */}
        <section className="tactical-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#E6A832]/25 bg-[#E6A832]/10 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6A832]/20 ring-1 ring-[#E6A832]/40">
                <Flame className="h-4 w-4 text-[#f2be57]" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  恐怖分子 · {demo.teamNames.t}
                </h2>
                <p className="text-[11px] text-[#f3c972]/80">
                  Terrorists · 初始进攻方
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-[#E6A832]/20 px-2.5 py-1 font-mono text-sm font-extrabold text-[#f3c364]">
              {demo.scores.t} 胜
            </span>
          </div>
          <div className="space-y-2.5 p-4">
            {demo.teams.t.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">未解析到该阵营玩家</p>
            ) : (
              demo.teams.t.map((player) => (
                <PlayerCard
                  key={player.steamid}
                  player={player}
                  side="t"
                  onClick={onSelectPlayer}
                />
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
