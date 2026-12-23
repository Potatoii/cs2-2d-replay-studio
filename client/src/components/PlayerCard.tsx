import { useState } from 'react';
import { Eye, Trophy } from 'lucide-react';
import type { PlayerSummary, TeamSide } from '../types';

interface PlayerCardProps {
  player: PlayerSummary;
  side: TeamSide;
  onClick: (player: PlayerSummary) => void;
}

export function PlayerCard({ player, side, onClick }: PlayerCardProps) {
  const [imgLoaded, setImgLoaded] = useState(false);
  const isCt = side === 'ct';
  const accentRing = isCt
    ? 'hover:border-[#5B9BD5]/70 hover:shadow-[#5B9BD5]/10'
    : 'hover:border-[#E6A832]/70 hover:shadow-[#E6A832]/10';
  const avatarBorder = isCt ? 'ring-[#5B9BD5]/40' : 'ring-[#E6A832]/40';

  return (
    <button
      type="button"
      onClick={() => onClick(player)}
      className={`group relative flex w-full items-center gap-4 rounded-xl border border-slate-800/90 bg-slate-900/65 p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:bg-slate-800/75 hover:shadow-xl ${accentRing}`}
    >
      {/* 头像 */}
      <div className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-800 ring-2 ${avatarBorder}`}>
        {!imgLoaded && (
          <div className="absolute inset-0 animate-pulse bg-slate-800" />
        )}
        <img
          src={player.avatarUrl}
          alt={player.name}
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgLoaded(true)}
          className={`h-full w-full object-cover transition duration-300 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>

      {/* 玩家信息与战绩 */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-base font-bold text-white">
            {player.name}
          </span>
          {player.mvps > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300"
              title="MVP 次数"
            >
              <Trophy className="h-2.5 w-2.5" />
              {player.mvps}
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-xs text-slate-400">
          <span>
            <strong className="text-slate-100">{player.kills}</strong>/
            <strong className="text-slate-300">{player.deaths}</strong>/
            <strong className="text-slate-300">{player.assists}</strong>
          </span>
          <span className={player.kd >= 1 ? 'text-emerald-400' : 'text-slate-400'}>
            KD {player.kd.toFixed(2)}
          </span>
          <span className="text-slate-500">DMG {player.damage}</span>
        </div>

        <div className="mt-1 truncate font-mono text-[10px] text-slate-500">
          SteamID: {player.steamid}
        </div>
      </div>

      {/* 右侧行动提示 */}
      <div className="flex shrink-0 flex-col items-end">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 transition ${
            isCt
              ? 'bg-[#5B9BD5]/10 text-[#86bced] ring-[#5B9BD5]/30 group-hover:bg-[#5B9BD5] group-hover:text-slate-950'
              : 'bg-[#E6A832]/10 text-[#f3c364] ring-[#E6A832]/30 group-hover:bg-[#E6A832] group-hover:text-slate-950'
          }`}
        >
          <Eye className="h-3.5 w-3.5" />
          2D 聚焦回放
        </span>
      </div>
    </button>
  );
}
