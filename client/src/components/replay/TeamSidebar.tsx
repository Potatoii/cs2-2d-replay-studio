import { memo } from 'react';
import { Shield, Flame, Eye, RotateCw, Bomb, Wrench } from 'lucide-react';
import type { ReplayData, ReplayRoundData } from '../../types';
import {
  isPlayerReloading,
  shortWeaponName,
  type ActiveBombActionState,
  type InterpolatedPlayer,
} from './replayMath';
import {
  AmmoIcon,
  ArmorIcon,
  C4Icon,
  DefuseKitIcon,
  UtilityIcon,
  WeaponIcon,
  classifyActiveHeld,
  getWeaponMaxClip,
} from './WeaponIcons';

interface TeamSidebarProps {
  side: 'ct' | 't';
  teamName: string;
  score: number;
  replay: ReplayData;
  round: ReplayRoundData;
  currentTick: number;
  activeBombAction: ActiveBombActionState | null;
  players: InterpolatedPlayer[];
  hiddenEnemy: boolean;
  focusedPlayerIdx: number | null;
  onSelectPlayer: (idx: number) => void;
}

export const TeamSidebar = memo(function TeamSidebar({
  side,
  teamName,
  score,
  replay,
  round,
  currentTick,
  activeBombAction,
  players,
  hiddenEnemy,
  focusedPlayerIdx,
  onSelectPlayer,
}: TeamSidebarProps) {
  const isCt = side === 'ct';
  const accentText = isCt ? 'text-[#5B9BD5]' : 'text-[#E6A832]';
  const accentBar = isCt ? 'bg-[#5B9BD5]/35' : 'bg-[#E6A832]/35';
  const accentBorder = isCt ? 'border-[#5B9BD5]/30' : 'border-[#E6A832]/30';
  const headerBg = isCt ? 'bg-[#5B9BD5]/12' : 'bg-[#E6A832]/12';

  return (
    <aside className="flex w-72 shrink-0 flex-col gap-2 overflow-y-auto px-2 py-2 xl:w-[310px]">
      {/* 队伍头部 */}
      <div
        className={`flex items-center justify-between rounded-xl border ${accentBorder} ${headerBg} px-3.5 py-2.5`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {isCt ? (
            <Shield className="h-4 w-4 shrink-0 text-[#5B9BD5]" />
          ) : (
            <Flame className="h-4 w-4 shrink-0 text-[#E6A832]" />
          )}
          <div className="min-w-0">
            <div className={`text-[10px] font-bold uppercase tracking-wider ${accentText}`}>
              {isCt ? 'COUNTER-TERRORISTS' : 'TERRORISTS'}
            </div>
            <div className="truncate text-sm font-extrabold text-white">{teamName}</div>
          </div>
        </div>
        <span className={`font-mono text-2xl font-extrabold ${accentText}`}>{score}</span>
      </div>

      {/* 5 名玩家卡片 */}
      <div className="space-y-1.5">
        {players.map((p) => {
          const info = replay.players[p.idx];
          if (!info) return null;
          const isFocused = focusedPlayerIdx === p.idx;

          const activeRaw = replay.weapons[p.activeWeaponIdx] || '';
          const primaryRaw = replay.weapons[p.primaryWeaponIdx] || '';
          const secondaryRaw = replay.weapons[p.secondaryWeaponIdx] || '';
          const primary = shortWeaponName(primaryRaw);
          const secondary = shortWeaponName(secondaryRaw);
          const heldKind = classifyActiveHeld(activeRaw);
          const maxClip = getWeaponMaxClip(activeRaw);
          const reloading =
            p.alive &&
            !hiddenEnemy &&
            (heldKind === 'primary' || heldKind === 'secondary') &&
            isPlayerReloading(round, p.idx, currentTick, replay.tickrate, p.ammo, maxClip);

          const hasAmmo =
            p.alive &&
            !hiddenEnemy &&
            (heldKind === 'primary' || heldKind === 'secondary') &&
            p.ammo >= 0;
          const ammoRatio = maxClip && maxClip > 0 ? p.ammo / maxClip : 1;
          const ammoColor =
            p.ammo === 0 || ammoRatio <= 0.15
              ? 'text-rose-400 bg-rose-500/15 ring-rose-500/35'
              : ammoRatio <= 0.35
                ? 'text-amber-300 bg-amber-500/15 ring-amber-500/30'
                : 'text-slate-100 bg-slate-900/85 ring-slate-700/80';

          const myBombAction =
            activeBombAction && activeBombAction.playerIdx === p.idx
              ? activeBombAction
              : null;

          const utilList: Array<{
            key: 'smoke' | 'flash' | 'he' | 'molotov' | 'decoy';
            count: number;
            activeClass: string;
            idleClass: string;
            title: string;
          }> = [
            {
              key: 'smoke',
              count: p.smokeCount,
              activeClass: 'bg-slate-200 text-slate-950 ring-1 ring-white shadow-sm scale-105',
              idleClass: 'bg-slate-300/15 text-slate-200',
              title: '烟雾弹',
            },
            {
              key: 'flash',
              count: p.flashCount,
              activeClass: 'bg-yellow-300 text-slate-950 ring-1 ring-yellow-100 shadow-sm scale-105',
              idleClass: 'bg-yellow-300/15 text-yellow-200',
              title: '闪光弹',
            },
            {
              key: 'he',
              count: p.heCount,
              activeClass: 'bg-rose-400 text-slate-950 ring-1 ring-rose-200 shadow-sm scale-105',
              idleClass: 'bg-rose-400/15 text-rose-200',
              title: '高爆手雷',
            },
            {
              key: 'molotov',
              count: p.molotovCount,
              activeClass: 'bg-orange-400 text-slate-950 ring-1 ring-orange-200 shadow-sm scale-105',
              idleClass: 'bg-orange-400/15 text-orange-200',
              title: '燃烧弹',
            },
            {
              key: 'decoy',
              count: p.decoyCount,
              activeClass: 'bg-violet-300 text-slate-950 ring-1 ring-violet-100 shadow-sm scale-105',
              idleClass: 'bg-violet-400/15 text-violet-200',
              title: '诱饵弹',
            },
          ];

          return (
            <button
              key={p.idx}
              type="button"
              onClick={() => onSelectPlayer(p.idx)}
              className={`relative w-full overflow-hidden rounded-xl border p-2 text-left transition-all ${
                isFocused
                  ? isCt
                    ? 'border-[#5B9BD5] bg-slate-800/95 ring-1 ring-[#5B9BD5]/60'
                    : 'border-[#E6A832] bg-slate-800/95 ring-1 ring-[#E6A832]/60'
                  : 'border-slate-800/90 bg-slate-950/75 hover:border-slate-700 hover:bg-slate-900/90'
              } ${!p.alive ? 'opacity-45' : ''}`}
            >
              {/* 血量进度背景条 */}
              {p.alive && !hiddenEnemy && (
                <div
                  className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-150 ${accentBar}`}
                  style={{ width: `${Math.max(0, Math.min(100, p.hp))}%` }}
                />
              )}

              <div className="relative flex items-center gap-2.5">
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-800 ring-1 ring-slate-600/50">
                  <img
                    src={info.avatarUrl}
                    alt={info.name}
                    className={`h-full w-full object-cover ${!p.alive ? 'grayscale' : ''}`}
                  />
                  {isFocused && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                      <Eye className="h-4 w-4 text-white drop-shadow" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  {/* 第一行：名字 + 实时弹药 + 血量 + 金钱 */}
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-bold text-white">
                      {info.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px]">
                      {reloading ? (
                        <span
                          className="inline-flex items-center gap-0.5 rounded bg-amber-400/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 ring-1 ring-amber-400/50 animate-pulse"
                          title="正在换弹"
                        >
                          <RotateCw className="h-2.5 w-2.5 animate-spin" />
                          {hasAmmo ? `${p.ammo}` : '换弹'}
                        </span>
                      ) : (
                        hasAmmo && (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 ${ammoColor}`}
                            title="当前弹匣剩余子弹"
                          >
                            <AmmoIcon className="h-2.5 w-2.5 opacity-80" />
                            <span>
                              {p.ammo}
                              {maxClip ? <span className="opacity-55">/{maxClip}</span> : null}
                            </span>
                          </span>
                        )
                      )}
                      {p.alive && !hiddenEnemy && (
                        <span className="font-bold text-white" title="生命值">
                          {p.hp}
                        </span>
                      )}
                      {!hiddenEnemy && (
                        <span className="text-emerald-400" title="当前金钱">
                          ${p.balance}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 第二行：护甲/钳子/C4 + 武器矢量图标(手持高亮) + 道具矢量图标(手持高亮) */}
                  {!hiddenEnemy ? (
                    <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex min-w-0 items-center gap-1 font-mono">
                        {p.alive && p.armor > 0 && (
                          <span
                            className={`inline-flex shrink-0 items-center rounded bg-slate-900/80 px-1 py-0.5 ${
                              isCt ? 'text-[#86bced]' : 'text-[#f3c364]'
                            }`}
                            title={p.helmet ? `头盔 + 防弹衣 (${p.armor})` : `防弹衣 (${p.armor})`}
                          >
                            <ArmorIcon helmet={p.helmet} className="h-3.5 w-3.5" />
                          </span>
                        )}
                        {p.alive && p.defuser && (
                          <span
                            className="inline-flex shrink-0 items-center rounded bg-[#5B9BD5]/25 px-1 py-0.5 text-[#86bced]"
                            title="拆弹器"
                          >
                            <DefuseKitIcon className="h-3.5 w-3.5" />
                          </span>
                        )}
                        {p.alive && p.hasC4 && (
                          <span
                            className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 font-bold transition ${
                              heldKind === 'c4'
                                ? 'bg-amber-300 text-slate-950 ring-1 ring-white shadow-sm scale-105'
                                : 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/40'
                            }`}
                            title={heldKind === 'c4' ? '手持 C4' : '携带 C4'}
                          >
                            <C4Icon className="h-3.5 w-3.5" />
                          </span>
                        )}

                        {/* 当前手持武器 CS2 原版图标（突出显示手里拿的主/副武器/刀） */}
                        {p.alive && heldKind === 'knife' ? (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-white/95 px-1.5 py-0.5 font-bold text-slate-950 shadow-sm"
                            title={`当前手持：${activeRaw || '匕首'}`}
                          >
                            <WeaponIcon weapon={activeRaw || 'knife'} className="h-3.5 w-7" />
                          </span>
                        ) : p.alive && heldKind === 'primary' && primary ? (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-white/20 px-1.5 py-0.5 font-bold text-white ring-1 ring-white/45"
                            title={`当前手持：${primaryRaw}`}
                          >
                            <WeaponIcon weapon={primaryRaw} className="h-3.5 w-9" />
                          </span>
                        ) : p.alive && heldKind === 'secondary' && secondary ? (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-white/20 px-1.5 py-0.5 font-bold text-white ring-1 ring-white/45"
                            title={`当前手持：${secondaryRaw}`}
                          >
                            <WeaponIcon weapon={secondaryRaw} className="h-3.5 w-6" />
                          </span>
                        ) : p.alive && primary ? (
                          <span
                            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-slate-400"
                            title={`背负主武器：${primaryRaw}`}
                          >
                            <WeaponIcon weapon={primaryRaw} className="h-3.5 w-8 opacity-70" />
                          </span>
                        ) : p.alive && secondary ? (
                          <span
                            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-slate-400"
                            title={`副武器：${secondaryRaw}`}
                          >
                            <WeaponIcon weapon={secondaryRaw} className="h-3.5 w-6 opacity-70" />
                          </span>
                        ) : !p.alive ? (
                          <span className="text-slate-500">已阵亡</span>
                        ) : null}
                      </div>

                      {/* 右侧道具矢量图标（手持对应道具时发光高亮） */}
                      {p.alive && (
                        <div className="flex shrink-0 items-center gap-0.5 font-mono text-[10px]">
                          {utilList.map(
                            (u) =>
                              u.count > 0 && (
                                <span
                                  key={u.key}
                                  title={`${u.title}${heldKind === u.key ? '（手持中）' : ''}`}
                                  className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-bold transition ${
                                    heldKind === u.key ? u.activeClass : u.idleClass
                                  }`}
                                >
                                  <UtilityIcon type={u.key} className="h-3 w-3" />
                                  {u.count > 1 && <span>{u.count}</span>}
                                </span>
                              )
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-1 text-[10px] text-slate-500">
                      {p.alive ? '存活（战争迷雾已隐藏装备）' : '已阵亡'}
                    </div>
                  )}
                </div>
              </div>

              {/* 下包 / 拆包实时进度条 */}
              {myBombAction && !hiddenEnemy && (
                <div className="relative mt-2 overflow-hidden rounded-md bg-slate-900/90 px-2 py-1 ring-1 ring-slate-700/80">
                  <div
                    className={`absolute inset-y-0 left-0 transition-all duration-75 ${
                      myBombAction.type === 'plant'
                        ? 'bg-gradient-to-r from-orange-600/80 to-red-500/85'
                        : 'bg-gradient-to-r from-sky-600/80 to-cyan-400/85'
                    }`}
                    style={{ width: `${Math.round(myBombAction.progress * 100)}%` }}
                  />
                  <div className="relative flex items-center justify-between font-mono text-[10px] font-bold text-white">
                    <span className="inline-flex items-center gap-1">
                      {myBombAction.type === 'plant' ? (
                        <>
                          <Bomb className="h-3 w-3" /> 正在下包 C4
                        </>
                      ) : (
                        <>
                          <Wrench className="h-3 w-3" /> 正在拆包{' '}
                          {myBombAction.hasKit ? '(5s)' : '(10s)'}
                        </>
                      )}
                    </span>
                    <span>{myBombAction.remainingSec.toFixed(1)}s</span>
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
});
