export type TeamSide = 'ct' | 't';

export type RecordEngine = 'cs2_ffmpeg' | 'cs2_startmovie' | 'hlae';

export type VideoEncoder = 'h264_nvenc' | 'h264_amf' | 'h264_qsv' | 'libx264';

export type ExportJobStatus =
  | 'queued'
  | 'preparing'
  | 'launching_cs2'
  | 'loading_demo'
  | 'locking_pov'
  | 'recording'
  | 'encoding'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface PlayerSummary {
  steamid: string;
  accountId: string;
  name: string;
  initialSide: TeamSide;
  teamNumber: number; // 2 = T, 3 = CT
  clanName?: string;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  score: number;
  mvps: number;
  kd: number;
  avatarUrl: string;
}

export interface RoundInfo {
  roundNumber: number;
  freezeEndTick: number;
  endTick: number;
  winner?: TeamSide;
  reason?: string;
  durationSeconds: number;
}

export interface ParsedDemo {
  id: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  source: 'upload' | 'workspace';
  parsedAt: string;
  mapName: string;
  serverName?: string;
  tickrate: number;
  totalTicks: number;
  durationSeconds: number;
  totalRounds: number;
  scores: {
    ct: number; // 初始 CT 阵营最终总分
    t: number;  // 初始 T 阵营最终总分
  };
  teamNames: {
    ct: string;
    t: string;
  };
  teams: {
    ct: PlayerSummary[];
    t: PlayerSummary[];
  };
  rounds: RoundInfo[];
}

export interface WorkspaceDemoFile {
  fileName: string;
  fileSize: number;
  modifiedAt: string;
  importedDemoId?: string;
}

export interface EnvConfig {
  cs2Path: string;
  ffmpegPath: string;
  hlaePath: string;
  steamPath: string;
  steamApiKey: string;
  defaultEncoder: VideoEncoder | 'auto';
  defaultAudioDevice: string;
  defaultEngine: RecordEngine;
}

export interface EnvStatus {
  cs2Found: boolean;
  cs2Path: string;
  cs2GameDir: string;
  steamFound: boolean;
  steamPath: string;
  avatarCacheDir: string;
  avatarCacheFound: boolean;
  ffmpegFound: boolean;
  ffmpegPath: string;
  ffmpegVersion: string;
  hlaeFound: boolean;
  hlaePath: string;
  availableEncoders: VideoEncoder[];
  recommendedEncoder: VideoEncoder;
  audioDevices: string[];
  diskFreeGB: number;
  os: string;
  warnings: string[];
  config: EnvConfig;
}

export interface GsiPlayerState {
  health?: number;
  armor?: number;
  helmet?: boolean;
  flashed?: number;
  smoked?: number;
  burning?: number;
  money?: number;
  round_kills?: number;
  round_killhs?: number;
}

export interface GsiAllPlayer {
  name?: string;
  observer_slot?: number;
  team?: 'CT' | 'T' | string;
  state?: GsiPlayerState;
  match_stats?: {
    kills?: number;
    assists?: number;
    deaths?: number;
    mvps?: number;
    score?: number;
  };
}

export interface GsiPayload {
  provider?: {
    name?: string;
    appid?: number;
    version?: number;
    steamid?: string;
    timestamp?: number;
  };
  map?: {
    mode?: string;
    name?: string;
    phase?: 'warmup' | 'live' | 'intermission' | 'gameover' | string;
    round?: number;
    team_ct?: { score?: number; name?: string };
    team_t?: { score?: number; name?: string };
  };
  round?: {
    phase?: 'freezetime' | 'live' | 'over' | string;
    win_team?: 'CT' | 'T' | string;
  };
  player?: {
    steamid?: string;
    name?: string;
    observer_slot?: number;
    team?: 'CT' | 'T' | string;
    activity?: 'playing' | 'menu' | 'textinput' | string;
    state?: GsiPlayerState;
  };
  allplayers?: Record<string, GsiAllPlayer>;
  previously?: Record<string, unknown>;
}

export interface GsiLiveState {
  connected: boolean;
  lastUpdateAt: number;
  mapName: string;
  mapPhase: string;
  roundPhase: string;
  currentRound: number;
  scoreCt: number;
  scoreT: number;
  spectatingSteamId: string;
  spectatingName: string;
  spectatingSlot: number | null;
  targetAlive: boolean | null;
  playerCount: number;
  observerSlots: Record<string, { slot: number | null; name: string; team: string; alive: boolean }>;
}

export interface ExportRequest {
  demoId: string;
  playerSteamId: string;
  mode: 'full' | 'range';
  startRound?: number;
  endRound?: number;
  width?: number;
  height?: number;
  fps?: number;
  encoder?: VideoEncoder | 'auto';
  engine?: RecordEngine;
  audioDevice?: string;
  showXray?: boolean;
  cleanHud?: boolean;
  quality?: 'high' | 'balanced' | 'compact';
}

export interface ExportJob {
  id: string;
  demoId: string;
  demoFileName: string;
  mapName: string;
  playerSteamId: string;
  playerName: string;
  playerSide: TeamSide;
  playerAvatarUrl: string;
  mode: 'full' | 'range';
  startRound: number;
  endRound: number;
  totalRounds: number;
  width: number;
  height: number;
  fps: number;
  encoder: VideoEncoder;
  engine: RecordEngine;
  audioDevice: string;
  showXray: boolean;
  cleanHud: boolean;
  quality: 'high' | 'balanced' | 'compact';
  status: ExportJobStatus;
  statusMessage: string;
  progress: number; // 0 - 100
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  recordedSeconds: number;
  estimatedSeconds: number;
  outputFileName: string;
  outputFilePath: string;
  outputFileSize: number;
  error?: string;
  logs: string[];
  gsi?: {
    currentRound: number;
    scoreCt: number;
    scoreT: number;
    mapPhase: string;
    spectatingName: string;
    spectatingSteamId: string;
    lockedOnTarget: boolean;
  };
}

// ============================================================
// 2D Web Demo Replay Types
// ============================================================

export interface MapRadarMeta {
  mapName: string;
  displayName: string;
  posX: number;
  posY: number;
  scale: number;
  hasLowerLayer: boolean;
  lowerAltitudeMax?: number;
  radarUrl: string;
  lowerRadarUrl?: string;
}

export interface ReplayPlayerInfo {
  idx: number;
  steamid: string;
  name: string;
  initialSide: TeamSide;
  avatarUrl: string;
}

export interface MatchPlayerStats {
  steamid: string;
  name: string;
  initialSide: TeamSide;
  avatarUrl: string;
  kills: number;
  deaths: number;
  assists: number;
  kd: number;
  adr: number;
  hsKills: number;
  hsPercent: number;
  firstKills: number;
  firstDeaths: number;
  mvps: number;
  score: number;
  damage: number;
  enemiesFlashed: number;
}

// 紧凑玩家帧元组（减少整场 JSON 体积，60fps 前端插值极快）
// [playerIdx, x, y, z, yaw, hp, armor, flags, balance, activeWeaponIdx, primaryWeaponIdx, secondaryWeaponIdx, utilPacked, flashSec10, teamNum, ammo]
// flags bitmask: 1=alive, 2=helmet, 4=defuser, 8=scoped, 16=hasC4, 32=isDefusing
// utilPacked: smoke | (flash << 4) | (he << 8) | (molotov << 12)
// flashSec10: round(flash_duration * 10)
// ammo: 手持枪械时为当前弹匣子弹数 (>=0)，刀/道具/C4/阵亡时为 -1
export type ReplayPlayerTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number
];

export interface ReplayFrame {
  tick: number;
  players: ReplayPlayerTuple[];
}

export interface ReplayKillEvent {
  tick: number;
  attackerIdx: number; // -1 for world/suicide
  victimIdx: number;
  assisterIdx: number; // -1 if none
  weapon: string;
  headshot: boolean;
  throughSmoke: boolean;
  penetrated: number;
  noScope: boolean;
  attackerBlind: boolean;
  assistedFlash: boolean;
  attackerX: number;
  attackerY: number;
  victimX: number;
  victimY: number;
  attackerTeam: number;
  victimTeam: number;
}

export interface ReplayFireEvent {
  tick: number;
  playerIdx: number;
  x: number;
  y: number;
  yaw: number;
  weapon: string;
}

export interface ReplaySmokeEvent {
  id: number;
  startTick: number;
  endTick: number;
  throwerIdx: number;
  throwerTeam: number;
  x: number;
  y: number;
  z: number;
}

export interface ReplayInfernoEvent {
  id: number;
  startTick: number;
  endTick: number;
  throwerIdx: number;
  throwerTeam: number;
  x: number;
  y: number;
  z: number;
}

export interface ReplayDecoyEvent {
  id: number;
  startTick: number;
  endTick: number;
  throwerIdx: number;
  throwerTeam: number;
  x: number;
  y: number;
  z: number;
}

export interface ReplayDetonateEvent {
  tick: number;
  type: 'flash' | 'he';
  throwerIdx: number;
  throwerTeam: number;
  x: number;
  y: number;
  z: number;
}

export interface ReplayBombEvent {
  tick: number;
  type: 'planted' | 'dropped' | 'pickup' | 'defused' | 'exploded';
  playerIdx: number;
  x: number;
  y: number;
  z: number;
}

export interface ReplayReloadEvent {
  tick: number;
  playerIdx: number;
}

export interface ReplayBombAction {
  type: 'plant' | 'defuse';
  playerIdx: number;
  startTick: number;
  endTick: number;
  durationTicks: number;
  completed: boolean;
  hasKit?: boolean;
  x: number;
  y: number;
}

export interface ReplayGrenadeTrack {
  id: number;
  type: 'smoke' | 'flash' | 'he' | 'molotov' | 'decoy';
  throwerIdx: number;
  throwerTeam: number;
  points: Array<[number, number, number, number]>; // [tick, x, y, z]
}

export type BuyType = 'P' | 'Eco' | 'Force' | 'Full';

export interface ReplayRoundData {
  roundNumber: number;
  startTick: number;
  freezeEndTick: number;
  endTick: number;
  displayEndTick: number;
  winner?: TeamSide;
  winnerTeamNum?: number; // 2=T, 3=CT
  reason?: string;
  scoreCtBefore: number;
  scoreTBefore: number;
  scoreCtAfter: number;
  scoreTAfter: number;
  // 本回合初始 CT/T 分别是初始哪一方（处理半场换边）
  ctIsInitialCt: boolean;
  buyTypeCt: BuyType;
  buyTypeT: BuyType;
  frames: ReplayFrame[];
  kills: ReplayKillEvent[];
  fires: ReplayFireEvent[];
  smokes: ReplaySmokeEvent[];
  infernos: ReplayInfernoEvent[];
  decoys: ReplayDecoyEvent[];
  detonates: ReplayDetonateEvent[];
  bombs: ReplayBombEvent[];
  reloads: ReplayReloadEvent[];
  bombActions: ReplayBombAction[];
  grenadeTracks: ReplayGrenadeTrack[];
}

export interface ReplayData {
  version: number;
  demoId: string;
  fileName: string;
  mapName: string;
  serverName?: string;
  tickrate: number;
  sampleStep: number;
  scores: {
    ct: number; // 初始 CT 最终总分
    t: number;  // 初始 T 最终总分
  };
  teamNames: {
    ct: string;
    t: string;
  };
  mapMeta: MapRadarMeta;
  weapons: string[];
  players: ReplayPlayerInfo[];
  stats: MatchPlayerStats[];
  rounds: ReplayRoundData[];
}
