import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import {
  parseEvents,
  parseHeader,
  parsePlayerInfo,
  parseTicks,
} from '@laihoe/demoparser2';
import type { ParsedDemo, PlayerSummary, RoundInfo, TeamSide } from '../types';
import { isValidSteamId64, steamId64ToAccountId } from './avatarService';

interface RawPlayerInfo {
  name?: string;
  steamid?: string | number;
  team_number?: number;
}

interface RawEvent {
  event_name?: string;
  tick?: number;
  round?: number;
  winner?: string;
  reason?: string;
}

interface RawTickRow {
  name?: string;
  steamid?: string | number;
  team_num?: number;
  team_clan_name?: string;
  team_rounds_total?: number;
  kills_total?: number;
  deaths_total?: number;
  assists_total?: number;
  damage_total?: number;
  score?: number;
  mvps?: number;
  tick?: number;
}

function toSteamIdString(val: string | number | undefined): string {
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function numToSide(teamNum: number | undefined): TeamSide | null {
  if (teamNum === 3) return 'ct';
  if (teamNum === 2) return 't';
  return null;
}

function winnerToSide(winner: string | undefined): TeamSide | undefined {
  if (!winner) return undefined;
  const w = String(winner).toUpperCase();
  if (w === 'CT' || w === '3') return 'ct';
  if (w === 'T' || w === '2') return 't';
  return undefined;
}

function buildAvatarUrl(steamid: string, name: string, side: TeamSide): string {
  const params = new URLSearchParams({ name, side });
  return `/api/avatars/${steamid}?${params.toString()}`;
}

export function parseDemoFile(
  filePath: string,
  originalFileName: string,
  source: 'upload' | 'workspace'
): ParsedDemo {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Demo 文件不存在: ${filePath}`);
  }

  const stat = fs.statSync(filePath);
  const header = parseHeader(filePath) as Record<string, string | undefined>;
  const mapName = (header.map_name || 'unknown').trim() || 'unknown';
  const serverName = header.server_name ? String(header.server_name).trim() : undefined;

  const rawPlayers = (parsePlayerInfo(filePath) as RawPlayerInfo[]) || [];
  const roundEvents = ((parseEvents(filePath, ['round_freeze_end', 'round_end']) as RawEvent[]) || [])
    .filter((e) => typeof e.tick === 'number');
  const freezeEnds = roundEvents.filter((e) => e.event_name === 'round_freeze_end');
  const roundEnds = roundEvents.filter((e) => e.event_name === 'round_end');

  freezeEnds.sort((a, b) => (a.tick || 0) - (b.tick || 0));
  roundEnds.sort((a, b) => (a.tick || 0) - (b.tick || 0));

  // 过滤无效回合（CS2 热身结束后可能存在重复或 tick 极近的 round_end）
  const cleanRoundEnds: RawEvent[] = [];
  for (const re of roundEnds) {
    const prev = cleanRoundEnds[cleanRoundEnds.length - 1];
    if (prev && Math.abs((re.tick || 0) - (prev.tick || 0)) < 128) {
      cleanRoundEnds[cleanRoundEnds.length - 1] = re;
    } else {
      cleanRoundEnds.push(re);
    }
  }

  const tickrate = 64;
  const firstFreezeTick =
    freezeEnds.length > 0
      ? (freezeEnds[0].tick as number)
      : cleanRoundEnds.length > 0
        ? Math.max(1, (cleanRoundEnds[0].tick as number) - 1000)
        : 1000;

  const lastRoundEndTick =
    cleanRoundEnds.length > 0
      ? (cleanRoundEnds[cleanRoundEnds.length - 1].tick as number)
      : firstFreezeTick + 6400;

  // 构建回合时间线
  const rounds: RoundInfo[] = cleanRoundEnds.map((re, idx) => {
    const endTick = re.tick as number;
    const prevEndTick = idx > 0 ? (cleanRoundEnds[idx - 1].tick as number) : 0;
    const matchingFreeze = freezeEnds.find(
      (fe) => (fe.tick as number) > prevEndTick && (fe.tick as number) < endTick
    );
    const freezeEndTick = matchingFreeze ? (matchingFreeze.tick as number) : Math.max(prevEndTick, endTick - 4000);
    const durationSeconds = Math.max(1, Math.round((endTick - freezeEndTick) / tickrate));
    return {
      roundNumber: typeof re.round === 'number' && re.round > 0 ? re.round : idx + 1,
      freezeEndTick,
      endTick,
      winner: winnerToSide(re.winner),
      reason: re.reason,
      durationSeconds,
    };
  });

  // 采样首回合冻结结束 tick 与终局 tick 获取初始阵营和最终战绩
  let firstTicks: RawTickRow[] = [];
  let lastTicks: RawTickRow[] = [];
  try {
    firstTicks = parseTicks(
      filePath,
      ['team_num', 'team_clan_name', 'team_rounds_total'],
      [firstFreezeTick]
    ) as RawTickRow[];
  } catch {
    firstTicks = [];
  }

  try {
    lastTicks = parseTicks(
      filePath,
      [
        'team_num',
        'team_clan_name',
        'team_rounds_total',
        'kills_total',
        'deaths_total',
        'assists_total',
        'damage_total',
        'score',
        'mvps',
      ],
      [lastRoundEndTick]
    ) as RawTickRow[];
  } catch {
    lastTicks = [];
  }

  const firstBySteam = new Map<string, RawTickRow>();
  for (const row of firstTicks) {
    const sid = toSteamIdString(row.steamid);
    if (sid) firstBySteam.set(sid, row);
  }

  const lastBySteam = new Map<string, RawTickRow>();
  for (const row of lastTicks) {
    const sid = toSteamIdString(row.steamid);
    if (sid) lastBySteam.set(sid, row);
  }

  const playerMap = new Map<string, PlayerSummary>();
  const seedFromList = (sid: string, nameRaw: string | undefined, fallbackTeamNum: number | undefined) => {
    if (!isValidSteamId64(sid)) return;
    if (playerMap.has(sid)) return;

    const firstRow = firstBySteam.get(sid);
    const lastRow = lastBySteam.get(sid);

    const initialTeamNum = firstRow?.team_num ?? fallbackTeamNum ?? lastRow?.team_num;
    const initialSide = numToSide(initialTeamNum);
    if (!initialSide) return; // 跳过旁观者/未知阵营

    const name = (firstRow?.name || lastRow?.name || nameRaw || `Player_${sid.slice(-4)}`).trim();
    const kills = Number(lastRow?.kills_total ?? 0);
    const deaths = Number(lastRow?.deaths_total ?? 0);
    const assists = Number(lastRow?.assists_total ?? 0);
    const damage = Number(lastRow?.damage_total ?? 0);
    const score = Number(lastRow?.score ?? 0);
    const mvps = Number(lastRow?.mvps ?? 0);
    const kd = deaths > 0 ? Number((kills / deaths).toFixed(2)) : Number(kills.toFixed(2));
    const clanName = (firstRow?.team_clan_name || lastRow?.team_clan_name || '').trim() || undefined;

    playerMap.set(sid, {
      steamid: sid,
      accountId: steamId64ToAccountId(sid),
      name,
      initialSide,
      teamNumber: initialSide === 'ct' ? 3 : 2,
      clanName,
      kills,
      deaths,
      assists,
      damage,
      score,
      mvps,
      kd,
      avatarUrl: buildAvatarUrl(sid, name, initialSide),
    });
  };

  for (const p of rawPlayers) {
    seedFromList(toSteamIdString(p.steamid), p.name, p.team_number);
  }
  // 补齐可能在 parseTicks 出现但不在 parsePlayerInfo 的玩家
  for (const row of firstTicks) {
    seedFromList(toSteamIdString(row.steamid), row.name, row.team_num);
  }

  const ctPlayers: PlayerSummary[] = [];
  const tPlayers: PlayerSummary[] = [];
  for (const p of playerMap.values()) {
    if (p.initialSide === 'ct') ctPlayers.push(p);
    else tPlayers.push(p);
  }

  // 按总击杀/得分降序排列，方便浏览
  const sortPlayers = (arr: PlayerSummary[]) =>
    arr.sort((a, b) => b.kills - a.kills || b.damage - a.damage || b.score - a.score);
  sortPlayers(ctPlayers);
  sortPlayers(tPlayers);

  // 通过初始阵营成员在终局 tick 中的 team_rounds_total 准确获取双方最终比分（规避半场换边混淆）
  const resolveFinalScore = (players: PlayerSummary[]): number => {
    for (const p of players) {
      const row = lastBySteam.get(p.steamid);
      if (row && typeof row.team_rounds_total === 'number') {
        return row.team_rounds_total;
      }
    }
    return 0;
  };

  const scoreCt = resolveFinalScore(ctPlayers);
  const scoreT = resolveFinalScore(tPlayers);

  const pickTeamName = (players: PlayerSummary[], fallback: string): string => {
    const counts = new Map<string, number>();
    for (const p of players) {
      if (p.clanName) {
        counts.set(p.clanName, (counts.get(p.clanName) || 0) + 1);
      }
    }
    let best = '';
    let bestCount = 0;
    for (const [k, v] of counts.entries()) {
      if (v > bestCount) {
        best = k;
        bestCount = v;
      }
    }
    return best || fallback;
  };

  const totalTicks = Math.max(lastRoundEndTick, firstFreezeTick);
  const durationSeconds = Math.max(
    1,
    Math.round((lastRoundEndTick - Math.max(0, firstFreezeTick - 640)) / tickrate)
  );

  return {
    id: uuidv4().slice(0, 12),
    fileName: originalFileName,
    filePath,
    fileSize: stat.size,
    source,
    parsedAt: new Date().toISOString(),
    mapName,
    serverName,
    tickrate,
    totalTicks,
    durationSeconds,
    totalRounds: rounds.length || Math.max(scoreCt + scoreT, 0),
    scores: {
      ct: scoreCt,
      t: scoreT,
    },
    teamNames: {
      ct: pickTeamName(ctPlayers, 'Counter-Terrorists'),
      t: pickTeamName(tPlayers, 'Terrorists'),
    },
    teams: {
      ct: ctPlayers,
      t: tPlayers,
    },
    rounds,
  };
}
