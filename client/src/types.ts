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
  teamNumber: number;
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
    ct: number;
    t: number;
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
  progress: number;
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
  attackerIdx: number;
  victimIdx: number;
  assisterIdx: number;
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
  points: Array<[number, number, number, number]>;
}

export type BuyType = 'P' | 'Eco' | 'Force' | 'Full';

export interface ReplayRoundData {
  roundNumber: number;
  startTick: number;
  freezeEndTick: number;
  endTick: number;
  displayEndTick: number;
  winner?: TeamSide;
  winnerTeamNum?: number;
  reason?: string;
  scoreCtBefore: number;
  scoreTBefore: number;
  scoreCtAfter: number;
  scoreTAfter: number;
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
    ct: number;
    t: number;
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

export interface ReplaySettings {
  showNames: boolean;
  showWeapons: boolean;
  showKillFeed: boolean;
  showTracers: boolean;
  showAvatarsOnMap: boolean;
  dynamicFraming: boolean;
  followFocused: boolean;
  skipFreezeTime: boolean;
  swapTeams: boolean;
  iconScale: number;
  showKillsOnTimeline: boolean;
  showC4OnTimeline: boolean;
  showSmokeOnTimeline: boolean;
  showFireOnTimeline: boolean;
  showFlashOnTimeline: boolean;
  showHeOnTimeline: boolean;
}

export type PovFilter = 'both' | 'ct' | 't';

export interface CacheBucketStat {
  count: number;
  bytes: number;
}

export interface CacheStats {
  avatars: CacheBucketStat;
  radars: CacheBucketStat;
  replays: CacheBucketStat;
}

export interface ReplayDefaultsConfig {
  defaultDualLayerMode: 'auto' | 'default' | 'lower' | 'split';
  showAvatarsOnMap: boolean;
  showNames: boolean;
  showWeapons: boolean;
  showTracers: boolean;
  showKillFeed: boolean;
  skipFreezeTime: boolean;
  iconScale: number;
}
