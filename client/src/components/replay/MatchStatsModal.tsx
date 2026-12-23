import { X, Shield, Flame } from 'lucide-react';
import type { ReplayData } from '../../types';
import { formatMapName } from '../../utils';

interface MatchStatsModalProps {
  replay: ReplayData;
  onClose: () => void;
}

export function MatchStatsModal({ replay, onClose }: MatchStatsModalProps) {
  const ctStats = replay.stats
    .filter((s) => s.initialSide === 'ct')
    .sort((a, b) => b.kills - a.kills || b.adr - a.adr);
  const tStats = replay.stats
    .filter((s) => s.initialSide === 't')
    .sort((a, b) => b.kills - a.kills || b.adr - a.adr);

  const renderTable = (
    title: string,
    score: number,
    side: 'ct' | 't',
    rows: typeof ctStats
  ) => {
    const isCt = side === 'ct';
    return (
      <div className="overflow-hidden rounded-xl border border-slate-800">
        <div
          className={`flex items-center justify-between px-4 py-2.5 ${
            isCt ? 'bg-[#5B9BD5]/15' : 'bg-[#E6A832]/15'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            {isCt ? (
              <Shield className="h-4 w-4 text-[#5B9BD5]" />
            ) : (
              <Flame className="h-4 w-4 text-[#E6A832]" />
            )}
            <span>{title}</span>
          </div>
          <span
            className={`font-mono text-lg font-extrabold ${
              isCt ? 'text-[#5B9BD5]' : 'text-[#E6A832]'
            }`}
          >
            {score}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 font-mono text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2">玩家</th>
                <th className="px-2 py-2 text-right">K</th>
                <th className="px-2 py-2 text-right">D</th>
                <th className="px-2 py-2 text-right">A</th>
                <th className="px-2 py-2 text-right">K/D</th>
                <th className="px-2 py-2 text-right">ADR</th>
                <th className="px-2 py-2 text-right">HS%</th>
                <th className="px-2 py-2 text-right">FK</th>
                <th className="px-2 py-2 text-right">FD</th>
                <th className="px-2 py-2 text-right">MVP</th>
                <th className="px-3 py-2 text-right">得分</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 bg-slate-900/40 font-mono">
              {rows.map((p) => (
                <tr key={p.steamid} className="hover:bg-slate-800/40">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={p.avatarUrl}
                        alt={p.name}
                        className="h-7 w-7 rounded-md object-cover"
                      />
                      <span className="font-sans text-xs font-semibold text-white">
                        {p.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-white">{p.kills}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{p.deaths}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{p.assists}</td>
                  <td
                    className={`px-2 py-2 text-right font-semibold ${
                      p.kd >= 1 ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {p.kd.toFixed(2)}
                  </td>
                  <td className="px-2 py-2 text-right text-slate-200">{p.adr}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{p.hsPercent}%</td>
                  <td className="px-2 py-2 text-right text-emerald-300">{p.firstKills}</td>
                  <td className="px-2 py-2 text-right text-rose-300">{p.firstDeaths}</td>
                  <td className="px-2 py-2 text-right text-amber-300">{p.mvps}</td>
                  <td className="px-3 py-2 text-right text-slate-200">{p.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="tactical-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              整场战绩统计 · {formatMapName(replay.mapName)}
            </h2>
            <p className="text-xs text-slate-400">
              {replay.teamNames.ct} {replay.scores.ct} : {replay.scores.t}{' '}
              {replay.teamNames.t} · 共 {replay.rounds.length} 回合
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

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {renderTable(replay.teamNames.ct, replay.scores.ct, 'ct', ctStats)}
          {renderTable(replay.teamNames.t, replay.scores.t, 't', tStats)}
        </div>
      </div>
    </div>
  );
}
