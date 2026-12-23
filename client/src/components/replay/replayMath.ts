import type {
  MapRadarMeta,
  ReplayBombEvent,
  ReplayPlayerTuple,
  ReplayRoundData,
} from '../../types';

export interface InterpolatedPlayer {
  idx: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  armor: number;
  alive: boolean;
  helmet: boolean;
  defuser: boolean;
  scoped: boolean;
  hasC4: boolean;
  isDefusing: boolean;
  balance: number;
  activeWeaponIdx: number;
  primaryWeaponIdx: number;
  secondaryWeaponIdx: number;
  smokeCount: number;
  flashCount: number;
  heCount: number;
  molotovCount: number;
  decoyCount: number;
  flashSec: number;
  teamNum: number; // 2=T, 3=CT
  ammo: number; // -1 表示非枪械
}

export const RADAR_SIZE = 1024;
export const CS2_ROUND_TIME_SEC = 115; // 1:55
export const CS2_BOMB_TIME_SEC = 40;

export function worldToRadar(x: number, y: number, meta: MapRadarMeta): { x: number; y: number } {
  return {
    x: (x - meta.posX) / meta.scale,
    y: (meta.posY - y) / meta.scale,
  };
}

export function yawToCanvasRad(yaw: number): number {
  return (-yaw * Math.PI) / 180;
}

export function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return a + diff * t;
}

function tupleToPlayer(tup: ReplayPlayerTuple): InterpolatedPlayer {
  const flags = tup[7];
  const util = tup[12];
  return {
    idx: tup[0],
    x: tup[1],
    y: tup[2],
    z: tup[3],
    yaw: tup[4],
    hp: tup[5],
    armor: tup[6],
    alive: (flags & 1) !== 0 && tup[5] > 0,
    helmet: (flags & 2) !== 0,
    defuser: (flags & 4) !== 0,
    scoped: (flags & 8) !== 0,
    hasC4: (flags & 16) !== 0,
    isDefusing: (flags & 32) !== 0,
    balance: tup[8],
    activeWeaponIdx: tup[9],
    primaryWeaponIdx: tup[10],
    secondaryWeaponIdx: tup[11],
    smokeCount: util & 0xf,
    flashCount: (util >> 4) & 0xf,
    heCount: (util >> 8) & 0xf,
    molotovCount: (util >> 12) & 0xf,
    decoyCount: (util >> 16) & 0xf,
    flashSec: tup[13] / 10,
    teamNum: tup[14],
    ammo: typeof tup[15] === 'number' ? tup[15] : -1,
  };
}

export function interpolatePlayers(
  round: ReplayRoundData,
  tick: number
): InterpolatedPlayer[] {
  const frames = round.frames;
  if (frames.length === 0) return [];
  if (tick <= frames[0].tick) return frames[0].players.map(tupleToPlayer);
  if (tick >= frames[frames.length - 1].tick) {
    return frames[frames.length - 1].players.map(tupleToPlayer);
  }

  // 二分查找所在区间
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].tick <= tick) lo = mid;
    else hi = mid;
  }

  const fA = frames[lo];
  const fB = frames[hi];
  const span = fB.tick - fA.tick;
  const alpha = span > 0 ? Math.max(0, Math.min(1, (tick - fA.tick) / span)) : 0;

  const mapB = new Map<number, ReplayPlayerTuple>();
  for (const tb of fB.players) mapB.set(tb[0], tb);

  return fA.players.map((ta) => {
    const p = tupleToPlayer(ta);
    const tb = mapB.get(ta[0]);
    if (!tb || !p.alive) return p;

    const aliveB = (tb[7] & 1) !== 0 && tb[5] > 0;
    if (!aliveB) return p;

    // 防止跨重生/传送出现长距离拉线
    const dx = tb[1] - ta[1];
    const dy = tb[2] - ta[2];
    if (dx * dx + dy * dy > 320 * 320) return p;

    p.x = ta[1] + dx * alpha;
    p.y = ta[2] + dy * alpha;
    p.z = ta[3] + (tb[3] - ta[3]) * alpha;
    p.yaw = lerpAngleDeg(ta[4], tb[4], alpha);
    return p;
  });
}

export interface BombLiveState {
  status: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded' | 'unknown';
  carrierIdx: number;
  x: number;
  y: number;
  z: number;
  plantedAtTick?: number;
  remainingSec?: number;
}

export function getBombState(
  round: ReplayRoundData,
  players: InterpolatedPlayer[],
  tick: number,
  tickrate: number
): BombLiveState {
  let latest: ReplayBombEvent | null = null;
  let plantedEvent: ReplayBombEvent | null = null;

  for (const b of round.bombs) {
    if (b.tick > tick) break;
    latest = b;
    if (b.type === 'planted') plantedEvent = b;
  }

  if (latest?.type === 'exploded') {
    return {
      status: 'exploded',
      carrierIdx: -1,
      x: latest.x,
      y: latest.y,
      z: latest.z,
      plantedAtTick: plantedEvent?.tick,
      remainingSec: 0,
    };
  }
  if (latest?.type === 'defused') {
    return {
      status: 'defused',
      carrierIdx: -1,
      x: latest.x,
      y: latest.y,
      z: latest.z,
      plantedAtTick: plantedEvent?.tick,
    };
  }
  if (latest?.type === 'planted') {
    const elapsed = (tick - latest.tick) / tickrate;
    return {
      status: 'planted',
      carrierIdx: -1,
      x: latest.x,
      y: latest.y,
      z: latest.z,
      plantedAtTick: latest.tick,
      remainingSec: Math.max(0, CS2_BOMB_TIME_SEC - elapsed),
    };
  }
  if (latest?.type === 'dropped') {
    return {
      status: 'dropped',
      carrierIdx: -1,
      x: latest.x,
      y: latest.y,
      z: latest.z,
    };
  }

  const carrier = players.find((p) => p.alive && p.hasC4);
  if (carrier) {
    return {
      status: 'carried',
      carrierIdx: carrier.idx,
      x: carrier.x,
      y: carrier.y,
      z: carrier.z,
    };
  }

  return { status: 'unknown', carrierIdx: -1, x: 0, y: 0, z: 0 };
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function shortWeaponName(raw: string | undefined): string {
  if (!raw) return '';
  const w = raw.replace(/^weapon_/i, '').trim();
  const map: Record<string, string> = {
    'AK-47': 'AK-47',
    'ak47': 'AK-47',
    'M4A1-S': 'M4A1-S',
    'm4a1_silencer': 'M4A1-S',
    'M4A4': 'M4A4',
    'm4a1': 'M4A4',
    'AWP': 'AWP',
    'awp': 'AWP',
    'USP-S': 'USP-S',
    'usp_silencer': 'USP-S',
    'Glock-18': 'Glock',
    'glock': 'Glock',
    'Desert Eagle': 'Deagle',
    'deagle': 'Deagle',
    'SSG 08': 'Scout',
    'ssg08': 'Scout',
    'FAMAS': 'FAMAS',
    'Galil AR': 'Galil',
    'galilar': 'Galil',
    'Dual Berettas': 'Dualies',
    'elite': 'Dualies',
    'Five-SeveN': '5-7',
    'fiveseven': '5-7',
    'Tec-9': 'Tec-9',
    'tec9': 'Tec-9',
    'CZ75-Auto': 'CZ75',
    'P250': 'P250',
    'MP9': 'MP9',
    'MAC-10': 'MAC-10',
    'mac10': 'MAC-10',
    'UMP-45': 'UMP',
    'P90': 'P90',
    'XM1014': 'XM1014',
    'MAG-7': 'MAG-7',
    'Nova': 'Nova',
    'Smoke Grenade': 'Smoke',
    'Flashbang': 'Flash',
    'High Explosive Grenade': 'HE',
    'Molotov': 'Molotov',
    'Incendiary Grenade': 'Incend.',
    'Decoy Grenade': 'Decoy',
    'C4 Explosive': 'C4',
    'Zeus x27': 'Zeus',
  };
  if (map[w]) return map[w];
  if (w.toLowerCase().includes('knife') || w.toLowerCase().includes('bayonet') || w.toLowerCase().includes('karambit')) {
    return 'Knife';
  }
  return w.length > 10 ? w.slice(0, 10) : w;
}

export function winReasonLabel(reason: string | undefined): string {
  switch (reason) {
    case 'ct_killed':
      return '全歼 CT';
    case 't_killed':
      return '全歼 T';
    case 'bomb_exploded':
      return 'C4 引爆';
    case 'bomb_defused':
      return '成功拆除 C4';
    case 'target_saved':
      return '时间耗尽';
    default:
      return reason || '回合结束';
  }
}

export interface ActiveBombActionState {
  type: 'plant' | 'defuse';
  playerIdx: number;
  progress: number; // 0..1
  remainingSec: number;
  totalSec: number;
  hasKit?: boolean;
  x: number;
  y: number;
}

export function getActiveBombAction(
  round: ReplayRoundData,
  tick: number,
  tickrate: number
): ActiveBombActionState | null {
  const actions = round.bombActions;
  if (!actions || actions.length === 0) return null;

  for (let i = actions.length - 1; i >= 0; i--) {
    const a = actions[i];
    if (tick >= a.startTick && tick <= a.endTick) {
      const elapsed = Math.max(0, tick - a.startTick);
      const progress = Math.max(0, Math.min(1, elapsed / Math.max(1, a.durationTicks)));
      const remainingSec = Math.max(0, (a.durationTicks - elapsed) / tickrate);
      return {
        type: a.type,
        playerIdx: a.playerIdx,
        progress,
        remainingSec,
        totalSec: a.durationTicks / tickrate,
        hasKit: a.hasKit,
        x: a.x,
        y: a.y,
      };
    }
  }
  return null;
}

export function isPlayerReloading(
  round: ReplayRoundData,
  playerIdx: number,
  tick: number,
  tickrate: number,
  currentAmmo: number,
  maxClip: number | null
): boolean {
  const reloads = round.reloads;
  if (!reloads || reloads.length === 0) return false;
  if (maxClip !== null && currentAmmo >= maxClip) return false;
  const maxWindow = Math.round(2.4 * tickrate);
  for (let i = reloads.length - 1; i >= 0; i--) {
    const rl = reloads[i];
    if (rl.tick > tick) continue;
    if (tick - rl.tick > maxWindow) break;
    if (rl.playerIdx === playerIdx) return true;
  }
  return false;
}

export function teamColor(teamNum: number): string {
  return teamNum === 3 ? '#5B9BD5' : '#E6A832';
}
