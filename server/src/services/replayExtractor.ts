import fs from 'fs';
import path from 'path';
import {
  parseEvent,
  parseEvents,
  parseGrenades,
  parseTicks,
} from '@laihoe/demoparser2';
import { REPLAYS_DIR, ensureDataDirs } from '../config';
import type {
  BuyType,
  MatchPlayerStats,
  ParsedDemo,
  ReplayBombAction,
  ReplayBombEvent,
  ReplayData,
  ReplayDecoyEvent,
  ReplayDetonateEvent,
  ReplayFireEvent,
  ReplayFrame,
  ReplayGrenadeTrack,
  ReplayInfernoEvent,
  ReplayKillEvent,
  ReplayPlayerInfo,
  ReplayPlayerTuple,
  ReplayReloadEvent,
  ReplayRoundData,
  ReplaySmokeEvent,
  TeamSide,
} from '../types';
import { getMapMeta, prewarmMapRadars } from './mapRadarService';

const REPLAY_CACHE_VERSION = 7;
const SAMPLE_STEP = 8; // 8 Hz (每 8 tick 一帧，前端 60fps 线性插值极丝滑)

interface RawEventRow {
  event_name?: string;
  tick?: number;
  round?: number;
  winner?: string;
  reason?: string;
  user_steamid?: string | number | null;
  attacker_steamid?: string | number | null;
  assister_steamid?: string | number | null;
  user_X?: number | null;
  user_Y?: number | null;
  user_Z?: number | null;
  user_yaw?: number | null;
  user_team_num?: number | null;
  attacker_X?: number | null;
  attacker_Y?: number | null;
  attacker_team_num?: number | null;
  weapon?: string | null;
  headshot?: boolean;
  thrusmoke?: boolean;
  penetrated?: number;
  noscope?: boolean;
  attackerblind?: boolean;
  assistedflash?: boolean;
  entityid?: number;
  x?: number | null;
  y?: number | null;
  z?: number | null;
  dmg_health?: number | null;
  haskit?: boolean | null;
  user_has_defuser?: boolean | null;
}

interface RawTickRow {
  tick?: number;
  steamid?: string | number;
  name?: string;
  X?: number | null;
  Y?: number | null;
  Z?: number | null;
  yaw?: number | null;
  health?: number | null;
  is_alive?: boolean | null;
  team_num?: number | null;
  active_weapon_name?: string | null;
  inventory?: string[] | null;
  armor_value?: number | null;
  has_helmet?: boolean | null;
  has_defuser?: boolean | null;
  balance?: number | null;
  flash_duration?: number | null;
  is_scoped?: boolean | null;
  active_weapon_ammo?: number | null;
  is_defusing?: boolean | null;
  haskit?: boolean | null;
  user_has_defuser?: boolean | null;
}

interface RawGrenadePoint {
  grenade_entity_id?: number;
  grenade_type?: string;
  steamid?: string | number;
  tick?: number;
  x?: number | null;
  y?: number | null;
  z?: number | null;
}

const PISTOL_KEYWORDS = [
  'glock',
  'usp',
  'p2000',
  'p250',
  'elite',
  'dual',
  'five-seven',
  'fiveseven',
  'tec-9',
  'tec9',
  'cz75',
  'deagle',
  'desert eagle',
  'revolver',
  'r8',
];

const IGNORE_WEAPON_FIRE = new Set([
  'weapon_knife',
  'weapon_knife_t',
  'weapon_bayonet',
  'weapon_smokegrenade',
  'weapon_flashbang',
  'weapon_hegrenade',
  'weapon_molotov',
  'weapon_incgrenade',
  'weapon_decoy',
  'weapon_c4',
]);

function round1(val: number | null | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

function toSid(v: string | number | null | undefined): string {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function isKnifeOrC4OrGrenade(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.includes('knife') ||
    n.includes('bayonet') ||
    n.includes('karambit') ||
    n.includes('daggers') ||
    n.includes('gloves') ||
    n.includes('c4') ||
    n.includes('smoke') ||
    n.includes('flashbang') ||
    n.includes('high explosive') ||
    n.includes('he grenade') ||
    n.includes('molotov') ||
    n.includes('incendiary') ||
    n.includes('decoy') ||
    n.includes('zeus')
  );
}

function isPistol(name: string): boolean {
  const n = name.toLowerCase();
  return PISTOL_KEYWORDS.some((kw) => n.includes(kw));
}

function classifyInventory(inv: string[] | null | undefined): {
  primary: string;
  secondary: string;
  hasC4: boolean;
  smoke: number;
  flash: number;
  he: number;
  molotov: number;
  decoy: number;
} {
  let primary = '';
  let secondary = '';
  let hasC4 = false;
  let smoke = 0;
  let flash = 0;
  let he = 0;
  let molotov = 0;
  let decoy = 0;

  if (!Array.isArray(inv)) {
    return { primary, secondary, hasC4, smoke, flash, he, molotov, decoy };
  }

  for (const raw of inv) {
    if (!raw) continue;
    const item = raw.trim();
    const low = item.toLowerCase();
    if (low === 'c4' || low.includes('c4 explosive')) {
      hasC4 = true;
    } else if (low.includes('smoke')) {
      smoke += 1;
    } else if (low.includes('flashbang')) {
      flash += 1;
    } else if (low.includes('he grenade') || low.includes('high explosive')) {
      he += 1;
    } else if (low.includes('molotov') || low.includes('incendiary')) {
      molotov += 1;
    } else if (low.includes('decoy')) {
      decoy += 1;
    } else if (isKnifeOrC4OrGrenade(item)) {
      continue;
    } else if (isPistol(item)) {
      if (!secondary) secondary = item;
    } else {
      if (!primary) primary = item;
    }
  }

  return { primary, secondary, hasC4, smoke, flash, he, molotov, decoy };
}

function classifyBuyType(roundNumber: number, avgSpendProxy: number): BuyType {
  if (roundNumber === 1 || roundNumber === 13) return 'P';
  if (avgSpendProxy >= 3200) return 'Full';
  if (avgSpendProxy >= 1700) return 'Force';
  return 'Eco';
}

function estimateWeaponValue(name: string): number {
  const n = name.toLowerCase();
  if (!n) return 0;
  if (n.includes('awp')) return 4750;
  if (n.includes('scar') || n.includes('g3sg1')) return 5000;
  if (n.includes('m4a4') || n.includes('m4a1') || n.includes('aug')) return 3000;
  if (n.includes('ak-47') || n.includes('sg 553')) return 2700;
  if (n.includes('famas') || n.includes('galil')) return 1950;
  if (n.includes('ssg')) return 1700;
  if (n.includes('p90')) return 2350;
  if (n.includes('mp9') || n.includes('mac-10') || n.includes('mp7') || n.includes('ump')) return 1300;
  if (n.includes('nova') || n.includes('xm1014') || n.includes('mag-7')) return 1400;
  if (n.includes('deagle') || n.includes('desert eagle')) return 700;
  if (n.includes('five-seven') || n.includes('tec-9') || n.includes('cz75')) return 500;
  if (n.includes('p250') || n.includes('elite') || n.includes('dual')) return 300;
  return 200;
}

function normalizeGrenadeType(raw: string | undefined): ReplayGrenadeTrack['type'] | null {
  const g = (raw || '').toLowerCase();
  if (g.includes('smoke')) return 'smoke';
  if (g.includes('flash')) return 'flash';
  if (g.includes('hegrenade') || g.includes('he_')) return 'he';
  if (g.includes('molotov') || g.includes('incendiary')) return 'molotov';
  if (g.includes('decoy')) return 'decoy';
  return null;
}

function cleanWeaponName(w: string | null | undefined): string {
  if (!w) return '';
  return w.replace(/^weapon_/i, '').trim();
}

export function getReplayCachePath(demoId: string): string {
  return path.join(REPLAYS_DIR, `${demoId}_v${REPLAY_CACHE_VERSION}.json`);
}

export function deleteReplayCache(demoId: string): void {
  for (const v of [1, 2, 3, 4, 5, 6, REPLAY_CACHE_VERSION]) {
    const p = path.join(REPLAYS_DIR, `${demoId}_v${v}.json`);
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore
    }
  }
}

export async function getOrBuildReplay(demo: ParsedDemo): Promise<ReplayData> {
  ensureDataDirs();
  const cachePath = getReplayCachePath(demo.id);
  if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as ReplayData;
      if (
        cached &&
        cached.version === REPLAY_CACHE_VERSION &&
        Array.isArray(cached.rounds) &&
        cached.rounds.length > 0
      ) {
        void prewarmMapRadars(demo.mapName);
        return cached;
      }
    } catch {
      // rebuild if corrupted
    }
  }

  const [replay] = await Promise.all([buildReplay(demo), prewarmMapRadars(demo.mapName)]);
  if (replay.rounds.length > 0) {
    const tmpPath = `${cachePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(replay), 'utf-8');
    fs.renameSync(tmpPath, cachePath);
  }
  return replay;
}

async function buildReplay(demo: ParsedDemo): Promise<ReplayData> {
  const filePath = demo.filePath;
  if (!fs.existsSync(filePath)) {
    throw new Error(`Demo 文件不存在: ${filePath}`);
  }

  const mapMeta = await getMapMeta(demo.mapName);

  // 1. 建立固定玩家索引表（CT 在前、T 在后）
  const players: ReplayPlayerInfo[] = [];
  const steamToIdx = new Map<string, number>();
  const summaryBySid = new Map(
    [...demo.teams.ct, ...demo.teams.t].map((p) => [p.steamid, p])
  );

  for (const p of [...demo.teams.ct, ...demo.teams.t]) {
    const idx = players.length;
    steamToIdx.set(p.steamid, idx);
    players.push({
      idx,
      steamid: p.steamid,
      name: p.name,
      initialSide: p.initialSide,
      avatarUrl: p.avatarUrl,
    });
  }

  // 武器字典表（索引 0 固定为空字符串）
  const weapons: string[] = [''];
  const weaponToIdx = new Map<string, number>([['', 0]]);
  const getWeaponIdx = (wRaw: string | null | undefined): number => {
    const w = (wRaw || '').trim();
    if (!w) return 0;
    const existing = weaponToIdx.get(w);
    if (existing !== undefined) return existing;
    const idx = weapons.length;
    weapons.push(w);
    weaponToIdx.set(w, idx);
    return idx;
  };

  // 2. 一次性批量提取全部所需事件（避免 22 次重复全核扫描大体积 Demo）
  const TARGET_EVENTS = [
    'round_freeze_end',
    'round_end',
    'player_death',
    'weapon_fire',
    'smokegrenade_detonate',
    'smokegrenade_expired',
    'inferno_startburn',
    'inferno_expire',
    'inferno_extinguish',
    'decoy_started',
    'decoy_detonate',
    'flashbang_detonate',
    'hegrenade_detonate',
    'bomb_planted',
    'bomb_dropped',
    'bomb_pickup',
    'bomb_defused',
    'bomb_exploded',
    'bomb_beginplant',
    'bomb_begindefuse',
    'weapon_reload',
    'player_hurt',
  ];

  const eventsByName = new Map<string, RawEventRow[]>();
  const EVENT_PLAYER_PROPS = ['X', 'Y', 'Z', 'yaw', 'team_num', 'has_defuser'];
  const pushEvent = (name: string, ev: RawEventRow) => {
    if (typeof ev.tick !== 'number') return;
    let bucket = eventsByName.get(name);
    if (!bucket) {
      bucket = [];
      eventsByName.set(name, bucket);
    }
    bucket.push(ev);
  };

  try {
    // 不要按 listGameEvents() 过滤：round_end 等合成事件不在其返回列表中，但 parseEvents 可直接解析
    const allEvents =
      (parseEvents(filePath, TARGET_EVENTS, EVENT_PLAYER_PROPS) as RawEventRow[]) || [];
    for (const ev of allEvents) {
      if (!ev.event_name) continue;
      pushEvent(ev.event_name, ev);
    }
  } catch (err) {
    console.warn(
      '[replayExtractor] parseEvents batch failed, falling back to per-event parseEvent:',
      err instanceof Error ? err.message : err
    );
    for (const name of TARGET_EVENTS) {
      try {
        const rows = (parseEvent(filePath, name, EVENT_PLAYER_PROPS) as RawEventRow[]) || [];
        for (const ev of rows) {
          pushEvent(name, { ...ev, event_name: name });
        }
      } catch {
        // 单个可选事件失败时仅跳过该事件，不影响其他回合与事件
      }
    }
  }

  const getBucket = (name: string): RawEventRow[] => eventsByName.get(name) || [];

  const freezeEnds = [...getBucket('round_freeze_end')].sort(
    (a, b) => (a.tick || 0) - (b.tick || 0)
  );
  const roundEndsRaw = [...getBucket('round_end')].sort(
    (a, b) => (a.tick || 0) - (b.tick || 0)
  );

  const roundEnds: RawEventRow[] = [];
  for (const re of roundEndsRaw) {
    const prev = roundEnds[roundEnds.length - 1];
    if (prev && Math.abs((re.tick || 0) - (prev.tick || 0)) < 128) {
      roundEnds[roundEnds.length - 1] = re;
    } else {
      roundEnds.push(re);
    }
  }

  const tickrate = demo.tickrate || 64;

  // 构建回合元数据
  const roundMetaList = roundEnds.map((re, i) => {
    const endTick = re.tick as number;
    const prevEndTick = i > 0 ? (roundEnds[i - 1].tick as number) : 0;
    const matchFreeze = freezeEnds.find(
      (fe) => (fe.tick as number) > prevEndTick && (fe.tick as number) < endTick
    );
    const freezeEndTick = matchFreeze
      ? (matchFreeze.tick as number)
      : Math.max(prevEndTick + 64, endTick - 4000);
    // 回合开始略早于 freeze_end 以便观看开局装备购买/跑位
    const startTick = Math.max(prevEndTick + 32, freezeEndTick - 256);
    const nextFreeze = i + 1 < freezeEnds.length ? (freezeEnds[i + 1].tick as number) : 0;
    const displayEndTick = nextFreeze > endTick ? Math.min(endTick + 256, nextFreeze - 64) : endTick + 256;

    const wRaw = String(re.winner || '').toUpperCase();
    const winner: TeamSide | undefined =
      wRaw === 'CT' || wRaw === '3' ? 'ct' : wRaw === 'T' || wRaw === '2' ? 't' : undefined;
    const winnerTeamNum = winner === 'ct' ? 3 : winner === 't' ? 2 : undefined;

    return {
      roundNumber: typeof re.round === 'number' && re.round > 0 ? re.round : i + 1,
      startTick,
      freezeEndTick,
      endTick,
      displayEndTick,
      winner,
      winnerTeamNum,
      reason: re.reason,
    };
  });

  // 3. 一次性批量采样所有回合的玩家帧（实测 16 回合仅 ~1.5s）
  const sampleTicks: number[] = [];
  const tickSet = new Set<number>();
  for (const rm of roundMetaList) {
    for (let t = rm.startTick; t <= rm.displayEndTick; t += SAMPLE_STEP) {
      if (!tickSet.has(t)) {
        tickSet.add(t);
        sampleTicks.push(t);
      }
    }
    if (!tickSet.has(rm.freezeEndTick)) {
      tickSet.add(rm.freezeEndTick);
      sampleTicks.push(rm.freezeEndTick);
    }
    if (!tickSet.has(rm.endTick)) {
      tickSet.add(rm.endTick);
      sampleTicks.push(rm.endTick);
    }
  }
  sampleTicks.sort((a, b) => a - b);

  const rawTickRows = (parseTicks(
    filePath,
    [
      'X',
      'Y',
      'Z',
      'yaw',
      'health',
      'is_alive',
      'team_num',
      'active_weapon_name',
      'active_weapon_ammo',
      'inventory',
      'armor_value',
      'has_helmet',
      'has_defuser',
      'is_defusing',
      'balance',
      'flash_duration',
      'is_scoped',
    ],
    sampleTicks
  ) as RawTickRow[]) || [];

  // 按 tick 聚合成 ReplayFrame
  const framesByTick = new Map<number, ReplayPlayerTuple[]>();
  for (const row of rawTickRows) {
    const t = row.tick;
    if (typeof t !== 'number') continue;
    const sid = toSid(row.steamid);
    const pIdx = steamToIdx.get(sid);
    if (pIdx === undefined) continue;

    const inv = classifyInventory(row.inventory);
    const alive = Boolean(row.is_alive && (row.health ?? 0) > 0);
    const helmet = Boolean(row.has_helmet);
    const defuser = Boolean(row.has_defuser);
    const scoped = Boolean(row.is_scoped);
    const isDefusing = Boolean(row.is_defusing);
    const flags =
      (alive ? 1 : 0) |
      (helmet ? 2 : 0) |
      (defuser ? 4 : 0) |
      (scoped ? 8 : 0) |
      (inv.hasC4 ? 16 : 0) |
      (isDefusing ? 32 : 0);

    const activeName = (row.active_weapon_name || '').trim();
    const ammo =
      alive &&
      activeName &&
      !isKnifeOrC4OrGrenade(activeName) &&
      typeof row.active_weapon_ammo === 'number' &&
      Number.isFinite(row.active_weapon_ammo) &&
      row.active_weapon_ammo >= 0
        ? Math.round(row.active_weapon_ammo)
        : -1;

    const utilPacked =
      (Math.min(15, inv.smoke) & 0xf) |
      ((Math.min(15, inv.flash) & 0xf) << 4) |
      ((Math.min(15, inv.he) & 0xf) << 8) |
      ((Math.min(15, inv.molotov) & 0xf) << 12) |
      ((Math.min(15, inv.decoy) & 0xf) << 16);

    const tuple: ReplayPlayerTuple = [
      pIdx,
      round1(row.X),
      round1(row.Y),
      round1(row.Z),
      round1(row.yaw),
      Math.max(0, Math.round(row.health ?? 0)),
      Math.max(0, Math.round(row.armor_value ?? 0)),
      flags,
      Math.max(0, Math.round(row.balance ?? 0)),
      getWeaponIdx(activeName),
      getWeaponIdx(inv.primary),
      getWeaponIdx(inv.secondary),
      utilPacked,
      Math.max(0, Math.round((row.flash_duration ?? 0) * 10)),
      Number(row.team_num ?? 0),
      ammo,
    ];

    let arr = framesByTick.get(t);
    if (!arr) {
      arr = [];
      framesByTick.set(t, arr);
    }
    arr.push(tuple);
  }

  // 4. 从批量事件分桶中直接读取全部游戏事件（零额外文件重扫）
  const rawKills = getBucket('player_death');
  const rawFires = getBucket('weapon_fire');
  const rawSmokeStart = getBucket('smokegrenade_detonate');
  const rawSmokeEnd = getBucket('smokegrenade_expired');
  const rawInfernoStart = getBucket('inferno_startburn');
  const rawInfernoEnd = getBucket('inferno_expire');
  const rawInfernoExt = getBucket('inferno_extinguish');
  const rawDecoyStart = getBucket('decoy_started');
  const rawDecoyEnd = getBucket('decoy_detonate');
  const rawFlash = getBucket('flashbang_detonate');
  const rawHe = getBucket('hegrenade_detonate');
  const rawBombPlanted = getBucket('bomb_planted');
  const rawBombDropped = getBucket('bomb_dropped');
  const rawBombPickup = getBucket('bomb_pickup');
  const rawBombDefused = getBucket('bomb_defused');
  const rawBombExploded = getBucket('bomb_exploded');
  const rawBombBeginPlant = getBucket('bomb_beginplant');
  const rawBombBeginDefuse = getBucket('bomb_begindefuse');
  const rawReloads = getBucket('weapon_reload');
  const rawHurt = getBucket('player_hurt');

  // 道具飞行轨迹（按单次投掷精确分段，彻底修复长局跨回合复用 grenade_entity_id 导致轨迹丢失/拼接）
  const grenadeTracksAll: Array<{
    startTick: number;
    endTick: number;
    track: ReplayGrenadeTrack;
  }> = [];
  let nextTrackUid = 1;
  try {
    const rawGrens = (parseGrenades(filePath) as RawGrenadePoint[]) || [];
    const byEnt = new Map<number, RawGrenadePoint[]>();
    for (const gp of rawGrens) {
      if (
        typeof gp.grenade_entity_id !== 'number' ||
        typeof gp.tick !== 'number' ||
        typeof gp.x !== 'number' ||
        typeof gp.y !== 'number'
      ) {
        continue;
      }
      let arr = byEnt.get(gp.grenade_entity_id);
      if (!arr) {
        arr = [];
        byEnt.set(gp.grenade_entity_id, arr);
      }
      arr.push(gp);
    }

    const flushSegment = (seg: RawGrenadePoint[]) => {
      if (seg.length < 2) return;
      const gType = normalizeGrenadeType(seg[0]?.grenade_type);
      if (!gType) return;

      // 截断烟雾等落地后静止不动的尾帧（起烟后实体会在原地保留 ~20s）
      let endIdx = seg.length - 1;
      let stationaryTicks = 0;
      let moved = false;
      for (let i = 1; i < seg.length; i++) {
        const prev = seg[i - 1];
        const cur = seg[i];
        const dist = Math.hypot((cur.x as number) - (prev.x as number), (cur.y as number) - (prev.y as number));
        if (dist >= 1.5) {
          moved = true;
          stationaryTicks = 0;
        } else if (moved) {
          stationaryTicks += (cur.tick as number) - (prev.tick as number);
          if (stationaryTicks > 24) {
            endIdx = i;
            break;
          }
        }
      }

      const trimmed = seg.slice(0, endIdx + 1);
      if (trimmed.length < 2) return;

      const sampled: Array<[number, number, number, number]> = [];
      for (let i = 0; i < trimmed.length; i += 4) {
        const p = trimmed[i];
        sampled.push([p.tick as number, round1(p.x), round1(p.y), round1(p.z)]);
      }
      const last = trimmed[trimmed.length - 1];
      if (sampled[sampled.length - 1][0] !== last.tick) {
        sampled.push([last.tick as number, round1(last.x), round1(last.y), round1(last.z)]);
      }
      const throwerSid = toSid(trimmed[0].steamid);
      const throwerIdx = steamToIdx.get(throwerSid) ?? -1;
      grenadeTracksAll.push({
        startTick: sampled[0][0],
        endTick: sampled[sampled.length - 1][0],
        track: {
          id: nextTrackUid++,
          type: gType,
          throwerIdx,
          throwerTeam: 0, // 在归入回合时根据当时帧填充
          points: sampled,
        },
      });
    };

    for (const pts of byEnt.values()) {
      pts.sort((a, b) => (a.tick || 0) - (b.tick || 0));
      let seg: RawGrenadePoint[] = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const prev = seg[seg.length - 1];
        const cur = pts[i];
        const dt = (cur.tick as number) - (prev.tick as number);
        const jump = Math.hypot((cur.x as number) - (prev.x as number), (cur.y as number) - (prev.y as number));
        const sameType = (cur.grenade_type || '') === (prev.grenade_type || '');
        const sameOwner = toSid(cur.steamid) === toSid(prev.steamid);

        if (dt > 16 || !sameType || !sameOwner || jump > 280) {
          flushSegment(seg);
          seg = [cur];
        } else {
          seg.push(cur);
        }
      }
      flushSegment(seg);
    }
  } catch {
    // 忽略部分老 demo parseGrenades 异常
  }

  // 构建烟雾弹与燃烧弹生命周期索引（按 entityid 保存全部升序结束 tick，避免长局复用 entityid 互相覆盖）
  const appendEndTick = (map: Map<number, number[]>, entityId: number | undefined, tick: number | undefined) => {
    if (typeof entityId !== 'number' || typeof tick !== 'number') return;
    let list = map.get(entityId);
    if (!list) {
      list = [];
      map.set(entityId, list);
    }
    list.push(tick);
  };

  const smokeEndById = new Map<number, number[]>();
  for (const se of rawSmokeEnd) appendEndTick(smokeEndById, se.entityid, se.tick);
  for (const list of smokeEndById.values()) list.sort((a, b) => a - b);

  const infernoEndById = new Map<number, number[]>();
  for (const ie of rawInfernoEnd) appendEndTick(infernoEndById, ie.entityid, ie.tick);
  for (const ix of rawInfernoExt) appendEndTick(infernoEndById, ix.entityid, ix.tick);
  for (const list of infernoEndById.values()) list.sort((a, b) => a - b);

  const decoyEndById = new Map<number, number[]>();
  for (const de of rawDecoyEnd) appendEndTick(decoyEndById, de.entityid, de.tick);
  for (const list of decoyEndById.values()) list.sort((a, b) => a - b);

  const findFirstEndTick = (
    endMap: Map<number, number[]>,
    entityId: number | undefined,
    startTick: number,
    maxDurationTicks: number
  ): number | null => {
    if (typeof entityId !== 'number') return null;
    const list = endMap.get(entityId);
    if (!list) return null;
    for (const t of list) {
      if (t > startTick && t <= startTick + maxDurationTicks) return t;
    }
    return null;
  };

  // 按玩家辅助查询某回合的阵营 teamNum (2 or 3)
  const playerTeamInFrame = (frame: ReplayFrame | undefined, pIdx: number): number => {
    if (!frame || pIdx < 0) return 0;
    const found = frame.players.find((t) => t[0] === pIdx);
    return found ? found[14] : 0;
  };

  // 统计累积器
  const statsMap = new Map<
    string,
    {
      kills: number;
      deaths: number;
      assists: number;
      hsKills: number;
      firstKills: number;
      firstDeaths: number;
      damage: number;
      enemiesFlashed: number;
    }
  >();
  for (const p of players) {
    statsMap.set(p.steamid, {
      kills: 0,
      deaths: 0,
      assists: 0,
      hsKills: 0,
      firstKills: 0,
      firstDeaths: 0,
      damage: 0,
      enemiesFlashed: 0,
    });
  }

  for (const h of rawHurt) {
    const aSid = toSid(h.attacker_steamid);
    const vSid = toSid(h.user_steamid);
    if (!aSid || aSid === vSid) continue;
    const st = statsMap.get(aSid);
    if (st && typeof h.dmg_health === 'number' && h.dmg_health > 0) {
      st.damage += Math.min(100, h.dmg_health);
    }
  }

  // 5. 组装每一回合数据
  let runningCtScore = 0; // 初始 CT 方得分
  let runningTScore = 0;  // 初始 T 方得分
  const rounds: ReplayRoundData[] = [];

  for (const rm of roundMetaList) {
    const roundFrames: ReplayFrame[] = [];
    for (const t of sampleTicks) {
      if (t >= rm.startTick && t <= rm.displayEndTick) {
        const playersTuple = framesByTick.get(t);
        if (playersTuple && playersTuple.length > 0) {
          roundFrames.push({ tick: t, players: playersTuple });
        }
      }
    }

    // 确定本回合哪个阵营是初始 CT / 初始 T（规避半场换边）
    const midFrame =
      roundFrames.find((f) => f.tick >= rm.freezeEndTick) || roundFrames[0];
    let ctIsInitialCt = true;
    if (midFrame) {
      let ctMatchInitial = 0;
      let ctCount = 0;
      for (const tup of midFrame.players) {
        if (tup[14] === 3) {
          ctCount += 1;
          if (players[tup[0]]?.initialSide === 'ct') ctMatchInitial += 1;
        }
      }
      if (ctCount > 0) ctIsInitialCt = ctMatchInitial * 2 >= ctCount;
    }

    const scoreCtBefore = runningCtScore;
    const scoreTBefore = runningTScore;
    if (rm.winner === 'ct') {
      if (ctIsInitialCt) runningCtScore += 1;
      else runningTScore += 1;
    } else if (rm.winner === 't') {
      if (ctIsInitialCt) runningTScore += 1;
      else runningCtScore += 1;
    }

    // 计算本回合双方经济局标签
    let ctEquipSum = 0;
    let ctEquipCount = 0;
    let tEquipSum = 0;
    let tEquipCount = 0;
    if (midFrame) {
      for (const tup of midFrame.players) {
        const wVal =
          estimateWeaponValue(weapons[tup[10]] || '') +
          estimateWeaponValue(weapons[tup[11]] || '') +
          (tup[6] > 0 ? ((tup[7] & 2) ? 1000 : 650) : 0);
        if (tup[14] === 3) {
          ctEquipSum += wVal;
          ctEquipCount += 1;
        } else if (tup[14] === 2) {
          tEquipSum += wVal;
          tEquipCount += 1;
        }
      }
    }
    const buyTypeCt = classifyBuyType(rm.roundNumber, ctEquipCount ? ctEquipSum / ctEquipCount : 0);
    const buyTypeT = classifyBuyType(rm.roundNumber, tEquipCount ? tEquipSum / tEquipCount : 0);

    // 本回合击杀事件
    const kills: ReplayKillEvent[] = [];
    for (const k of rawKills) {
      const t = k.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const aSid = toSid(k.attacker_steamid);
      const vSid = toSid(k.user_steamid);
      const asSid = toSid(k.assister_steamid);
      const attackerIdx = steamToIdx.get(aSid) ?? -1;
      const victimIdx = steamToIdx.get(vSid) ?? -1;
      const assisterIdx = steamToIdx.get(asSid) ?? -1;
      if (victimIdx === -1) continue;

      const aTeam = Number(k.attacker_team_num ?? playerTeamInFrame(midFrame, attackerIdx));
      const vTeam = Number(k.user_team_num ?? playerTeamInFrame(midFrame, victimIdx));

      kills.push({
        tick: t,
        attackerIdx,
        victimIdx,
        assisterIdx,
        weapon: cleanWeaponName(k.weapon),
        headshot: Boolean(k.headshot),
        throughSmoke: Boolean(k.thrusmoke),
        penetrated: Number(k.penetrated ?? 0),
        noScope: Boolean(k.noscope),
        attackerBlind: Boolean(k.attackerblind),
        assistedFlash: Boolean(k.assistedflash),
        attackerX: round1(k.attacker_X),
        attackerY: round1(k.attacker_Y),
        victimX: round1(k.user_X),
        victimY: round1(k.user_Y),
        attackerTeam: aTeam,
        victimTeam: vTeam,
      });

      // 累加玩家统计
      const aSt = statsMap.get(aSid);
      const vSt = statsMap.get(vSid);
      const asSt = statsMap.get(asSid);
      if (aSt && aSid !== vSid) {
        aSt.kills += 1;
        if (k.headshot) aSt.hsKills += 1;
      }
      if (vSt) vSt.deaths += 1;
      if (asSt) {
        asSt.assists += 1;
        if (k.assistedflash) asSt.enemiesFlashed += 1;
      }
    }

    kills.sort((a, b) => a.tick - b.tick);
    if (kills.length > 0) {
      const fk = kills[0];
      if (fk.attackerIdx >= 0 && fk.attackerIdx !== fk.victimIdx) {
        const st = statsMap.get(players[fk.attackerIdx].steamid);
        if (st) st.firstKills += 1;
      }
      const vst = statsMap.get(players[fk.victimIdx].steamid);
      if (vst) vst.firstDeaths += 1;
    }

    // 本回合开火弹道事件
    const fires: ReplayFireEvent[] = [];
    for (const fe of rawFires) {
      const t = fe.tick as number;
      if (t < rm.freezeEndTick || t > rm.displayEndTick) continue;
      const wRaw = (fe.weapon || '').toLowerCase();
      if (IGNORE_WEAPON_FIRE.has(wRaw) || wRaw.includes('knife') || wRaw.includes('bayonet')) continue;
      const pIdx = steamToIdx.get(toSid(fe.user_steamid)) ?? -1;
      if (pIdx === -1) continue;
      fires.push({
        tick: t,
        playerIdx: pIdx,
        x: round1(fe.user_X),
        y: round1(fe.user_Y),
        yaw: round1(fe.user_yaw),
        weapon: cleanWeaponName(fe.weapon),
      });
    }

    // 烟雾弹（CS2 实测持续 ~22.06s，严格匹配首个合理结束 tick 并钳制在当前回合内）
    const smokes: ReplaySmokeEvent[] = [];
    const smokeMaxTicks = Math.round(24 * tickrate);
    const smokeFallbackTicks = Math.round(22 * tickrate);
    for (const sm of rawSmokeStart) {
      const t = sm.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const throwerIdx = steamToIdx.get(toSid(sm.user_steamid)) ?? -1;
      const matchedEnd = findFirstEndTick(smokeEndById, sm.entityid, t, smokeMaxTicks);
      const rawEnd = matchedEnd ?? t + smokeFallbackTicks;
      const endTick = Math.min(rm.displayEndTick, Math.max(t + 64, rawEnd));
      smokes.push({
        id: sm.entityid ?? t,
        startTick: t,
        endTick,
        throwerIdx,
        throwerTeam: playerTeamInFrame(midFrame, throwerIdx),
        x: round1(sm.x),
        y: round1(sm.y),
        z: round1(sm.z),
      });
    }

    // 燃烧弹（T 燃烧瓶 ~7.0s，CT 燃烧弹 ~5.5s，被烟扑灭会更短）
    const infernos: ReplayInfernoEvent[] = [];
    const infernoMaxTicks = Math.round(8.5 * tickrate);
    for (const inf of rawInfernoStart) {
      const t = inf.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const throwerIdx = steamToIdx.get(toSid(inf.user_steamid)) ?? -1;
      const throwerTeam = playerTeamInFrame(midFrame, throwerIdx);
      const fallbackSec = throwerTeam === 3 ? 5.5 : 7.0;
      const matchedEnd = findFirstEndTick(infernoEndById, inf.entityid, t, infernoMaxTicks);
      const rawEnd = matchedEnd ?? t + Math.round(fallbackSec * tickrate);
      const endTick = Math.min(rm.displayEndTick, Math.max(t + 32, rawEnd));
      infernos.push({
        id: inf.entityid ?? t,
        startTick: t,
        endTick,
        throwerIdx,
        throwerTeam,
        x: round1(inf.x),
        y: round1(inf.y),
        z: round1(inf.z),
      });
    }

    // 诱饵弹（落地激活发声 ~15–17s 后自爆）
    const decoys: ReplayDecoyEvent[] = [];
    const decoyMaxTicks = Math.round(22 * tickrate);
    const decoyFallbackTicks = Math.round(16 * tickrate);
    for (const dc of rawDecoyStart) {
      const t = dc.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const throwerIdx = steamToIdx.get(toSid(dc.user_steamid)) ?? -1;
      const throwerTeam = playerTeamInFrame(midFrame, throwerIdx);
      const matchedEnd = findFirstEndTick(decoyEndById, dc.entityid, t, decoyMaxTicks);
      const rawEnd = matchedEnd ?? t + decoyFallbackTicks;
      const endTick = Math.min(rm.displayEndTick, Math.max(t + 64, rawEnd));
      decoys.push({
        id: dc.entityid ?? t,
        startTick: t,
        endTick,
        throwerIdx,
        throwerTeam,
        x: round1(dc.x),
        y: round1(dc.y),
        z: round1(dc.z),
      });
    }

    // 闪光 / 高爆
    const detonates: ReplayDetonateEvent[] = [];
    for (const fl of rawFlash) {
      const t = fl.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const throwerIdx = steamToIdx.get(toSid(fl.user_steamid)) ?? -1;
      detonates.push({
        tick: t,
        type: 'flash',
        throwerIdx,
        throwerTeam: playerTeamInFrame(midFrame, throwerIdx),
        x: round1(fl.x),
        y: round1(fl.y),
        z: round1(fl.z),
      });
    }
    for (const he of rawHe) {
      const t = he.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const throwerIdx = steamToIdx.get(toSid(he.user_steamid)) ?? -1;
      detonates.push({
        tick: t,
        type: 'he',
        throwerIdx,
        throwerTeam: playerTeamInFrame(midFrame, throwerIdx),
        x: round1(he.x),
        y: round1(he.y),
        z: round1(he.z),
      });
    }
    detonates.sort((a, b) => a.tick - b.tick);

    // 炸弹 C4 事件
    const bombs: ReplayBombEvent[] = [];
    let lastPlantPos = { x: 0, y: 0, z: 0 };
    const pushBomb = (rows: RawEventRow[], type: ReplayBombEvent['type']) => {
      for (const b of rows) {
        const t = b.tick as number;
        if (t < rm.startTick || t > rm.displayEndTick) continue;
        const pIdx = steamToIdx.get(toSid(b.user_steamid)) ?? -1;
        let x = round1(b.user_X);
        let y = round1(b.user_Y);
        let z = round1(b.user_Z);
        if (type === 'planted') {
          lastPlantPos = { x, y, z };
        } else if ((type === 'defused' || type === 'exploded') && x === 0 && y === 0) {
          x = lastPlantPos.x;
          y = lastPlantPos.y;
          z = lastPlantPos.z;
        }
        bombs.push({ tick: t, type, playerIdx: pIdx, x, y, z });
      }
    };
    pushBomb(rawBombPlanted, 'planted');
    pushBomb(rawBombDropped, 'dropped');
    pushBomb(rawBombPickup, 'pickup');
    pushBomb(rawBombDefused, 'defused');
    pushBomb(rawBombExploded, 'exploded');
    bombs.sort((a, b) => a.tick - b.tick);
    // 再校正一次 defused/exploded 的坐标
    let plantCoord = { x: 0, y: 0, z: 0 };
    for (const b of bombs) {
      if (b.type === 'planted' && (b.x !== 0 || b.y !== 0)) {
        plantCoord = { x: b.x, y: b.y, z: b.z };
      } else if (
        (b.type === 'defused' || b.type === 'exploded') &&
        (plantCoord.x !== 0 || plantCoord.y !== 0)
      ) {
        b.x = plantCoord.x;
        b.y = plantCoord.y;
        b.z = plantCoord.z;
      }
    }

    // 换弹事件
    const reloads: ReplayReloadEvent[] = [];
    for (const rl of rawReloads) {
      const t = rl.tick as number;
      if (t < rm.startTick || t > rm.displayEndTick) continue;
      const pIdx = steamToIdx.get(toSid(rl.user_steamid)) ?? -1;
      if (pIdx === -1) continue;
      reloads.push({ tick: t, playerIdx: pIdx });
    }
    reloads.sort((a, b) => a.tick - b.tick);

    // 预计算下包 / 拆包实时进度动作区间
    const bombActions: ReplayBombAction[] = [];

    for (const bp of rawBombBeginPlant) {
      const startT = bp.tick as number;
      if (startT < rm.startTick || startT > rm.displayEndTick) continue;
      const pIdx = steamToIdx.get(toSid(bp.user_steamid)) ?? -1;
      if (pIdx === -1) continue;
      const durationTicks = Math.round(3.125 * tickrate); // 200 ticks
      const px = round1(bp.user_X);
      const py = round1(bp.user_Y);

      const plantedEvt = bombs.find(
        (b) =>
          b.type === 'planted' &&
          b.playerIdx === pIdx &&
          b.tick >= startT &&
          b.tick <= startT + durationTicks + 40
      );

      let completed = false;
      let endT = Math.min(rm.displayEndTick, startT + durationTicks - 4);
      if (plantedEvt) {
        completed = true;
        endT = plantedEvt.tick;
      } else {
        // 假包或被打断：找到玩家移动超过 35 单位、死亡或失去 C4 的首个帧
        for (const fr of roundFrames) {
          if (fr.tick <= startT + 4) continue;
          if (fr.tick > startT + durationTicks) break;
          const tup = fr.players.find((tp) => tp[0] === pIdx);
          if (!tup) continue;
          const alive = (tup[7] & 1) !== 0 && tup[5] > 0;
          const hasC4 = (tup[7] & 16) !== 0;
          const dist = Math.hypot(tup[1] - px, tup[2] - py);
          if (!alive || !hasC4 || dist > 35) {
            endT = fr.tick;
            break;
          }
        }
      }

      bombActions.push({
        type: 'plant',
        playerIdx: pIdx,
        startTick: startT,
        endTick: Math.max(startT + 4, endT),
        durationTicks,
        completed,
        x: px,
        y: py,
      });
    }

    for (const bd of rawBombBeginDefuse) {
      const startT = bd.tick as number;
      if (startT < rm.startTick || startT > rm.displayEndTick) continue;
      const pIdx = steamToIdx.get(toSid(bd.user_steamid)) ?? -1;
      if (pIdx === -1) continue;
      const hasKit = Boolean(bd.haskit ?? bd.user_has_defuser);
      const durationTicks = Math.round((hasKit ? 5 : 10) * tickrate); // 320 or 640 ticks
      const px = round1(bd.user_X);
      const py = round1(bd.user_Y);

      const defusedEvt = bombs.find(
        (b) =>
          b.type === 'defused' &&
          b.playerIdx === pIdx &&
          b.tick >= startT &&
          b.tick <= startT + durationTicks + 48
      );

      let completed = false;
      let endT = Math.min(rm.displayEndTick, startT + durationTicks - 4);
      if (defusedEvt) {
        completed = true;
        endT = defusedEvt.tick;
      } else {
        for (const fr of roundFrames) {
          if (fr.tick <= startT + 8) continue;
          if (fr.tick > startT + durationTicks) break;
          const tup = fr.players.find((tp) => tp[0] === pIdx);
          if (!tup) continue;
          const alive = (tup[7] & 1) !== 0 && tup[5] > 0;
          const stillDefusing = (tup[7] & 32) !== 0;
          if (!alive || !stillDefusing) {
            endT = fr.tick;
            break;
          }
        }
      }

      bombActions.push({
        type: 'defuse',
        playerIdx: pIdx,
        startTick: startT,
        endTick: Math.max(startT + 4, endT),
        durationTicks,
        completed,
        hasKit,
        x: px,
        y: py,
      });
    }
    bombActions.sort((a, b) => a.startTick - b.startTick);

    // 归类本回合的飞行中道具轨迹
    const grenadeTracks: ReplayGrenadeTrack[] = [];
    for (const gt of grenadeTracksAll) {
      if (gt.startTick >= rm.startTick - 64 && gt.startTick <= rm.displayEndTick) {
        grenadeTracks.push({
          ...gt.track,
          throwerTeam: playerTeamInFrame(midFrame, gt.track.throwerIdx),
        });
      }
    }

    rounds.push({
      roundNumber: rm.roundNumber,
      startTick: rm.startTick,
      freezeEndTick: rm.freezeEndTick,
      endTick: rm.endTick,
      displayEndTick: rm.displayEndTick,
      winner: rm.winner,
      winnerTeamNum: rm.winnerTeamNum,
      reason: rm.reason,
      scoreCtBefore,
      scoreTBefore,
      scoreCtAfter: runningCtScore,
      scoreTAfter: runningTScore,
      ctIsInitialCt,
      buyTypeCt,
      buyTypeT,
      frames: roundFrames,
      kills,
      fires,
      smokes,
      infernos,
      decoys,
      detonates,
      bombs,
      reloads,
      bombActions,
      grenadeTracks,
    });
  }

  // 生成最终统计表
  const totalRounds = Math.max(1, rounds.length);
  const stats: MatchPlayerStats[] = players.map((p) => {
    const acc = statsMap.get(p.steamid)!;
    const base = summaryBySid.get(p.steamid);
    const kills = base?.kills || acc.kills;
    const deaths = base?.deaths || acc.deaths;
    const assists = base?.assists || acc.assists;
    const damage = base?.damage || acc.damage;
    return {
      steamid: p.steamid,
      name: p.name,
      initialSide: p.initialSide,
      avatarUrl: p.avatarUrl,
      kills,
      deaths,
      assists,
      kd: deaths > 0 ? Number((kills / deaths).toFixed(2)) : kills,
      adr: Math.round(damage / totalRounds),
      hsKills: acc.hsKills,
      hsPercent: kills > 0 ? Math.round((acc.hsKills / kills) * 100) : 0,
      firstKills: acc.firstKills,
      firstDeaths: acc.firstDeaths,
      mvps: base?.mvps || 0,
      score: base?.score || 0,
      damage,
      enemiesFlashed: acc.enemiesFlashed,
    };
  });

  return {
    version: REPLAY_CACHE_VERSION,
    demoId: demo.id,
    fileName: demo.fileName,
    mapName: demo.mapName,
    serverName: demo.serverName,
    tickrate,
    sampleStep: SAMPLE_STEP,
    scores: {
      ct: demo.scores.ct || runningCtScore,
      t: demo.scores.t || runningTScore,
    },
    teamNames: demo.teamNames,
    mapMeta,
    weapons,
    players,
    stats,
    rounds,
  };
}
