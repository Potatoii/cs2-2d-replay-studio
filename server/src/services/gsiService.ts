import { EventEmitter } from 'events';
import type { GsiLiveState, GsiPayload } from '../types';

export class GsiService extends EventEmitter {
  private lastPayload: GsiPayload | null = null;
  private lastUpdateAt = 0;
  private demoActive = false;
  private lastMapPhase = '';

  public ingest(payload: GsiPayload): GsiLiveState {
    const prevPhase = this.lastMapPhase;
    this.lastPayload = payload;
    this.lastUpdateAt = Date.now();

    const state = this.getLiveState();

    // 当出现 map.name 且有 allplayers 或 player.activity === 'playing' 时认定 demo/对局已载入
    const nowLoaded = Boolean(
      state.mapName && (state.playerCount > 0 || payload.player?.activity === 'playing')
    );
    if (nowLoaded && !this.demoActive) {
      this.demoActive = true;
      this.emit('demoLoaded', state);
    } else if (!nowLoaded && this.demoActive && payload.player?.activity === 'menu') {
      this.demoActive = false;
      this.emit('demoUnloaded', state);
    }

    if (state.mapPhase && state.mapPhase !== prevPhase) {
      this.lastMapPhase = state.mapPhase;
      if (state.mapPhase === 'gameover') {
        this.emit('matchOver', state);
      }
    }

    this.emit('update', state, payload);
    return state;
  }

  public resetSession(): void {
    this.lastPayload = null;
    this.lastUpdateAt = 0;
    this.demoActive = false;
    this.lastMapPhase = '';
  }

  public getLiveState(targetSteamId?: string): GsiLiveState {
    const p = this.lastPayload;
    const connected = Date.now() - this.lastUpdateAt < 8000 && this.lastUpdateAt > 0;
    const observerSlots: GsiLiveState['observerSlots'] = {};

    let playerCount = 0;
    let targetAlive: boolean | null = null;

    if (p?.allplayers) {
      for (const [sid, info] of Object.entries(p.allplayers)) {
        playerCount += 1;
        const alive = (info.state?.health ?? 0) > 0;
        const slot = typeof info.observer_slot === 'number' ? info.observer_slot : null;
        observerSlots[sid] = {
          slot,
          name: info.name || sid,
          team: info.team || '',
          alive,
        };
        if (targetSteamId && sid === targetSteamId) {
          targetAlive = alive;
        }
      }
    }

    return {
      connected,
      lastUpdateAt: this.lastUpdateAt,
      mapName: p?.map?.name || '',
      mapPhase: p?.map?.phase || '',
      roundPhase: p?.round?.phase || '',
      currentRound: typeof p?.map?.round === 'number' ? p.map.round : 0,
      scoreCt: typeof p?.map?.team_ct?.score === 'number' ? p.map.team_ct.score : 0,
      scoreT: typeof p?.map?.team_t?.score === 'number' ? p.map.team_t.score : 0,
      spectatingSteamId: p?.player?.steamid ? String(p.player.steamid) : '',
      spectatingName: p?.player?.name || '',
      spectatingSlot:
        typeof p?.player?.observer_slot === 'number' ? p.player.observer_slot : null,
      targetAlive,
      playerCount,
      observerSlots,
    };
  }
}

export const gsiService = new GsiService();
