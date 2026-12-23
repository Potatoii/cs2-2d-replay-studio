import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Play } from 'lucide-react';
import type {
  PovFilter,
  ReplayData,
  ReplayRoundData,
  ReplaySettings,
} from '../../types';
import {
  RADAR_SIZE,
  getActiveBombAction,
  getBombState,
  interpolatePlayers,
  isPlayerReloading,
  shortWeaponName,
  teamColor,
  worldToRadar,
  yawToCanvasRad,
  type ActiveBombActionState,
  type InterpolatedPlayer,
} from './replayMath';
import { getWeaponMaxClip, weaponToCs2IconKey } from './WeaponIcons';

interface Stroke {
  points: Array<{ x: number; y: number }>;
  color: string;
}

interface CachedWeaponSprite {
  canvas: HTMLCanvasElement;
  natW: number;
  natH: number;
  pad: number;
}

interface RadarCanvasProps {
  replay: ReplayData;
  round: ReplayRoundData;
  currentTick: number;
  tickRef?: MutableRefObject<number>;
  subscribeTick?: (listener: (tick: number) => void) => () => void;
  activeBombAction: ActiveBombActionState | null;
  players: InterpolatedPlayer[];
  playing: boolean;
  drawMode: boolean;
  drawColor: string;
  clearDrawSignal: number;
  activeLayer: 'default' | 'lower';
  strictLayerFilter?: boolean;
  hidePauseOverlay?: boolean;
  layerBadge?: string;
  povFilter: PovFilter;
  focusedPlayerIdx: number | null;
  settings: ReplaySettings;
  onTogglePlay: () => void;
  onSelectPlayer: (idx: number | null) => void;
}

export function RadarCanvas({
  replay,
  round,
  currentTick,
  tickRef,
  subscribeTick,
  activeBombAction,
  players,
  playing,
  drawMode,
  drawColor,
  clearDrawSignal,
  activeLayer,
  strictLayerFilter = false,
  hidePauseOverlay = false,
  layerBadge,
  povFilter,
  focusedPlayerIdx,
  settings,
  onTogglePlay,
  onSelectPlayer,
}: RadarCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const radarImgRef = useRef<HTMLImageElement | null>(null);
  const lowerImgRef = useRef<HTMLImageElement | null>(null);
  const avatarCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const weaponSpriteCacheRef = useRef<Map<string, CachedWeaponSprite | 'loading' | 'error'>>(
    new Map()
  );
  const lastPlayersRef = useRef<InterpolatedPlayer[]>(players);
  const drawFrameRef = useRef<(tick: number) => void>(() => {});
  const [iconRevision, setIconRevision] = useState(0);
  const [radarRevision, setRadarRevision] = useState(0);
  const [renderVersion, setRenderVersion] = useState(0);
  const [radarLoaded, setRadarLoaded] = useState(false);

  const requestRedraw = useCallback(() => {
    setRenderVersion((v) => v + 1);
  }, []);

  const getWeaponSprite = (iconKey: string | null): CachedWeaponSprite | null => {
    if (!iconKey) return null;
    const cache = weaponSpriteCacheRef.current;
    const existing = cache.get(iconKey);
    if (existing && typeof existing === 'object' && 'canvas' in existing) {
      return existing;
    }
    if (existing === 'loading' || existing === 'error') return null;

    cache.set(iconKey, 'loading');
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 64;
        const natH = img.naturalHeight || 24;
        const bakeH = 48;
        const bakeW = Math.max(16, Math.round((natW / natH) * bakeH));
        const pad = 8;
        const off = document.createElement('canvas');
        off.width = bakeW + pad * 2;
        off.height = bakeH + pad * 2;
        const octx = off.getContext('2d');
        if (octx) {
          // 仅在 SVG 首次加载时烘焙一次黑色外阴影，彻底消除每帧 shadowBlur 与矢量重栅格化
          octx.shadowColor = 'rgba(0, 0, 0, 0.95)';
          octx.shadowBlur = 4;
          octx.shadowOffsetX = 0;
          octx.shadowOffsetY = 1.5;
          octx.drawImage(img, pad, pad, bakeW, bakeH);
        }
        cache.set(iconKey, { canvas: off, natW: bakeW, natH: bakeH, pad });
        setIconRevision((v) => v + 1);
      } catch {
        cache.set(iconKey, 'error');
      }
    };
    img.onerror = () => {
      cache.set(iconKey, 'error');
    };
    img.src = `/icons/cs2/${iconKey}.svg`;
    return null;
  };

  // 相机状态（以 1024×1024 雷达坐标为基准）
  const camRef = useRef({ x: 512, y: 512, zoom: 1 });
  const targetCamRef = useRef({ x: 512, y: 512, zoom: 1 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, lastX: 0, lastY: 0 });

  // 手绘战术笔触（雷达归一化坐标，缩放后依然对齐地图）
  const strokesRef = useRef<Stroke[]>([]);
  const drawingRef = useRef(false);

  useEffect(() => {
    strokesRef.current = [];
    requestRedraw();
  }, [clearDrawSignal, round.roundNumber, requestRedraw]);

  // 加载官方雷达底图（支持失败自动重试与上下层加载完成后立即重绘）
  useEffect(() => {
    let cancelled = false;
    const timers: number[] = [];
    setRadarLoaded(false);
    radarImgRef.current = null;
    lowerImgRef.current = null;

    const loadLayer = (
      baseUrl: string,
      onSuccess: (img: HTMLImageElement) => void,
      attempt = 0
    ) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        onSuccess(img);
        setRadarRevision((v) => v + 1);
      };
      img.onerror = () => {
        if (cancelled) return;
        if (attempt < 2) {
          const id = window.setTimeout(() => loadLayer(baseUrl, onSuccess, attempt + 1), 1500);
          timers.push(id);
        } else {
          setRadarLoaded(true);
          setRadarRevision((v) => v + 1);
        }
      };
      const sep = baseUrl.includes('?') ? '&' : '?';
      img.src = attempt === 0 ? baseUrl : `${baseUrl}${sep}retry=${attempt}&t=${Date.now()}`;
    };

    loadLayer(replay.mapMeta.radarUrl, (img) => {
      radarImgRef.current = img;
      setRadarLoaded(true);
    });

    if (replay.mapMeta.hasLowerLayer && replay.mapMeta.lowerRadarUrl) {
      loadLayer(replay.mapMeta.lowerRadarUrl, (img) => {
        lowerImgRef.current = img;
      });
    }

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [replay.mapMeta.radarUrl, replay.mapMeta.lowerRadarUrl, replay.mapMeta.hasLowerLayer]);

  // 预加载玩家 Steam 头像到 Canvas Image 缓存
  useEffect(() => {
    const cache = avatarCacheRef.current;
    for (const p of replay.players) {
      if (cache.has(p.idx)) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = p.avatarUrl;
      cache.set(p.idx, img);
    }
  }, [replay.players]);

  const screenToRadar = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 512, y: 512 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const baseScale = Math.min(rect.width, rect.height) / RADAR_SIZE;
    const totalScale = baseScale * camRef.current.zoom;
    return {
      x: (sx - rect.width / 2) / totalScale + camRef.current.x,
      y: (sy - rect.height / 2) / totalScale + camRef.current.y,
    };
  };

  // 主绘制函数（支持 60fps tickRef 解耦直绘，不再触发 React HUD 60Hz 重渲染）
  const drawFrame = (tick: number) => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tr = replay.tickrate || 64;
    const meta = replay.mapMeta;
    const framePlayers = subscribeTick ? interpolatePlayers(round, tick) : players;
    const frameBombAction = subscribeTick
      ? getActiveBombAction(round, tick, tr)
      : activeBombAction;
    lastPlayersRef.current = framePlayers;

    // 相机目标计算与平滑插值
    if (settings.followFocused && focusedPlayerIdx !== null) {
      const focused = framePlayers.find((p) => p.idx === focusedPlayerIdx && p.alive);
      if (focused) {
        const rp = worldToRadar(focused.x, focused.y, meta);
        targetCamRef.current = {
          x: Math.max(120, Math.min(RADAR_SIZE - 120, rp.x)),
          y: Math.max(120, Math.min(RADAR_SIZE - 120, rp.y)),
          zoom: Math.max(1.8, camRef.current.zoom),
        };
      }
    } else if (settings.dynamicFraming) {
      const alivePlayers = framePlayers.filter((p) => {
        if (!p.alive) return false;
        if (povFilter === 'ct') return p.teamNum === 3;
        if (povFilter === 't') return p.teamNum === 2;
        return true;
      });
      if (alivePlayers.length > 0) {
        let minX = RADAR_SIZE,
          maxX = 0,
          minY = RADAR_SIZE,
          maxY = 0;
        for (const p of alivePlayers) {
          const rp = worldToRadar(p.x, p.y, meta);
          if (rp.x < minX) minX = rp.x;
          if (rp.x > maxX) maxX = rp.x;
          if (rp.y < minY) minY = rp.y;
          if (rp.y > maxY) maxY = rp.y;
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const span = Math.max(maxX - minX, maxY - minY, 260) + 260;
        const zoom = Math.max(1, Math.min(2.3, RADAR_SIZE / span));
        targetCamRef.current = { x: cx, y: cy, zoom };
      }
    }

    if (settings.dynamicFraming || (settings.followFocused && focusedPlayerIdx !== null)) {
      const c = camRef.current;
      const t = targetCamRef.current;
      c.x += (t.x - c.x) * 0.14;
      c.y += (t.y - c.y) * 0.14;
      c.zoom += (t.zoom - c.zoom) * 0.14;
    }

    const cam = camRef.current;
    const baseScale = Math.min(width, height) / RADAR_SIZE;
    const scale = baseScale * cam.zoom;
    const iconScale = settings.iconScale || 1;
    const currentTick = tick;
    const playersList = framePlayers;
    const activeBombAct = frameBombAction;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // 变换到雷达 1024×1024 世界坐标系
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-cam.x, -cam.y);

    // 1. 雷达底图
    const mapImg =
      activeLayer === 'lower' && lowerImgRef.current
        ? lowerImgRef.current
        : radarImgRef.current;
    if (mapImg && mapImg.complete && mapImg.naturalWidth > 0) {
      ctx.globalAlpha = 0.94;
      ctx.drawImage(mapImg, 0, 0, RADAR_SIZE, RADAR_SIZE);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= RADAR_SIZE; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, RADAR_SIZE);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(RADAR_SIZE, i);
        ctx.stroke();
      }
      if (!radarLoaded) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 28px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('正在加载雷达底图...', 512, 512);
      }
    }

    const canSeeTeam = (teamNum: number): boolean => {
      if (povFilter === 'both') return true;
      return povFilter === 'ct' ? teamNum === 3 : teamNum === 2;
    };

    const isLowerZ = (z: number | undefined): boolean => {
      if (!meta.hasLowerLayer || typeof meta.lowerAltitudeMax !== 'number' || typeof z !== 'number') {
        return false;
      }
      return z < meta.lowerAltitudeMax;
    };

    const matchesActiveLayer = (z: number | undefined): boolean => {
      if (!meta.hasLowerLayer || typeof meta.lowerAltitudeMax !== 'number' || typeof z !== 'number') {
        return true;
      }
      const lower = z < meta.lowerAltitudeMax;
      return activeLayer === 'lower' ? lower : !lower;
    };

    const lookupPlayerZAtTick = (playerIdx: number, tick: number): number | undefined => {
      const frames = round.frames;
      if (frames.length === 0) return undefined;
      let bestFrame = frames[0];
      let bestDiff = Math.abs(bestFrame.tick - tick);
      for (const fr of frames) {
        const diff = Math.abs(fr.tick - tick);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestFrame = fr;
        }
        if (fr.tick > tick + 32) break;
      }
      const tup = bestFrame.players.find((tp) => tp[0] === playerIdx);
      return tup ? tup[3] : undefined;
    };

    // 2. 死亡标记 (X + 淡化名字)
    const deathSeen = new Set<number>();
    for (const k of round.kills) {
      if (k.tick > currentTick) break;
      if (deathSeen.has(k.victimIdx)) continue;
      deathSeen.add(k.victimIdx);
      if (strictLayerFilter) {
        const vz = lookupPlayerZAtTick(k.victimIdx, k.tick);
        if (!matchesActiveLayer(vz)) continue;
      }
      const vp = worldToRadar(k.victimX, k.victimY, meta);
      const c = teamColor(k.victimTeam);
      const r = 7 * iconScale;
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = c;
      ctx.lineWidth = 2.8 / Math.sqrt(cam.zoom);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(vp.x - r, vp.y - r);
      ctx.lineTo(vp.x + r, vp.y + r);
      ctx.moveTo(vp.x + r, vp.y - r);
      ctx.lineTo(vp.x - r, vp.y + r);
      ctx.stroke();
      if (settings.showNames) {
        const name = replay.players[k.victimIdx]?.name || '';
        ctx.font = `600 ${Math.round(11 * iconScale)}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(203,213,225,0.6)';
        ctx.fillText(name, vp.x, vp.y - r - 5);
      }
      ctx.restore();
    }

    // 3. 燃烧弹区域
    for (const inf of round.infernos) {
      if (currentTick < inf.startTick || currentTick > inf.endTick) continue;
      if (strictLayerFilter && !matchesActiveLayer(inf.z)) continue;
      const onOtherLayer = meta.hasLowerLayer && !matchesActiveLayer(inf.z);
      const pos = worldToRadar(inf.x, inf.y, meta);
      const radius = 148 / meta.scale;
      const remain = Math.max(0, (inf.endTick - currentTick) / tr);
      const total = Math.max(1, (inf.endTick - inf.startTick) / tr);
      const pulse = 0.92 + Math.sin(currentTick * 0.25) * 0.08;
      const tc = teamColor(inf.throwerTeam);

      ctx.save();
      if (onOtherLayer) ctx.globalAlpha = 0.25;
      const grad = ctx.createRadialGradient(pos.x, pos.y, 4, pos.x, pos.y, radius * pulse);
      grad.addColorStop(0, 'rgba(255, 140, 30, 0.72)');
      grad.addColorStop(0.65, 'rgba(239, 68, 68, 0.42)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0.05)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = tc;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, -Math.PI / 2, -Math.PI / 2 + (remain / total) * Math.PI * 2);
      ctx.stroke();

      // 纯矢量火焰图标 + 剩余秒数（避免跨平台 emoji 显示异常）
      ctx.save();
      ctx.translate(pos.x, pos.y - 4 * iconScale);
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.moveTo(0, -8 * iconScale);
      ctx.quadraticCurveTo(6 * iconScale, -1 * iconScale, 4.5 * iconScale, 4.5 * iconScale);
      ctx.quadraticCurveTo(0, 8 * iconScale, -4.5 * iconScale, 4.5 * iconScale);
      ctx.quadraticCurveTo(-6 * iconScale, -1 * iconScale, 0, -8 * iconScale);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff7ed';
      ctx.font = `800 ${Math.round(10 * iconScale)}px JetBrains Mono, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.ceil(remain)}s`, pos.x, pos.y + 8 * iconScale);
      ctx.restore();
    }

    // 4. 烟雾弹云团 + 倒计时环
    for (const sm of round.smokes) {
      if (currentTick < sm.startTick || currentTick > sm.endTick) continue;
      if (strictLayerFilter && !matchesActiveLayer(sm.z)) continue;
      const onOtherLayer = meta.hasLowerLayer && !matchesActiveLayer(sm.z);
      const pos = worldToRadar(sm.x, sm.y, meta);
      const radius = 144 / meta.scale;
      const remain = Math.max(0, (sm.endTick - currentTick) / tr);
      const total = Math.max(1, (sm.endTick - sm.startTick) / tr);
      const tc = teamColor(sm.throwerTeam);

      ctx.save();
      const fade = (remain < 2 ? remain / 2 : 1) * (onOtherLayer ? 0.28 : 1);
      const grad = ctx.createRadialGradient(pos.x, pos.y, radius * 0.15, pos.x, pos.y, radius);
      grad.addColorStop(0, `rgba(215, 222, 232, ${0.72 * fade})`);
      grad.addColorStop(0.7, `rgba(148, 163, 184, ${0.58 * fade})`);
      grad.addColorStop(1, `rgba(100, 116, 139, ${0.18 * fade})`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = tc;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, -Math.PI / 2, -Math.PI / 2 + (remain / total) * Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${Math.round(13 * iconScale)}px JetBrains Mono, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(remain)), pos.x, pos.y + 1);
      ctx.restore();
    }

    // 4.5 落地激活中的诱饵弹（声波扩散脉冲 + 原版 decoy 图标 + 阵营倒计时环）
    for (const dc of round.decoys || []) {
      const isBurst = currentTick > dc.endTick && currentTick <= dc.endTick + 24;
      if (currentTick < dc.startTick || (currentTick > dc.endTick && !isBurst)) continue;
      if (strictLayerFilter && !matchesActiveLayer(dc.z)) continue;
      const onOtherLayer = meta.hasLowerLayer && !matchesActiveLayer(dc.z);
      const pos = worldToRadar(dc.x, dc.y, meta);
      const tc = teamColor(dc.throwerTeam);

      if (isBurst) {
        const bp = (currentTick - dc.endTick) / 24;
        ctx.save();
        ctx.globalAlpha = (1 - bp) * (onOtherLayer ? 0.3 : 1);
        ctx.strokeStyle = '#c4b5fd';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 8 + 26 * bp, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const remain = Math.max(0, (dc.endTick - currentTick) / tr);
      const total = Math.max(1, (dc.endTick - dc.startTick) / tr);
      const baseR = 14 * iconScale;
      const wavePhase = ((currentTick - dc.startTick) % 48) / 48;

      ctx.save();
      if (onOtherLayer) ctx.globalAlpha = 0.28;

      // 周期性紫色声波脉冲环（模拟诱饵弹伪造枪声）
      ctx.strokeStyle = `rgba(196, 181, 253, ${(1 - wavePhase) * 0.75})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, baseR + wavePhase * 34 * iconScale, 0, Math.PI * 2);
      ctx.stroke();

      // 底圆 + 阵营色剩余时间圆弧
      ctx.fillStyle = 'rgba(30, 27, 75, 0.82)';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, baseR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(196, 181, 253, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, baseR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = tc;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(
        pos.x,
        pos.y,
        baseR,
        -Math.PI / 2,
        -Math.PI / 2 + (remain / total) * Math.PI * 2
      );
      ctx.stroke();

      const decoySprite = getWeaponSprite('decoy');
      if (decoySprite) {
        const dh = 13 * iconScale;
        const s = dh / decoySprite.natH;
        const dw = decoySprite.natW * s;
        const pd = decoySprite.pad * s;
        ctx.drawImage(
          decoySprite.canvas,
          pos.x - dw / 2 - pd,
          pos.y - dh / 2 - pd,
          dw + pd * 2,
          dh + pd * 2
        );
      }

      ctx.fillStyle = '#ddd6fe';
      ctx.strokeStyle = 'rgba(11, 14, 20, 0.95)';
      ctx.lineWidth = 3;
      ctx.font = `700 ${Math.round(9.5 * iconScale)}px JetBrains Mono, monospace`;
      ctx.textAlign = 'center';
      ctx.strokeText(`${Math.ceil(remain)}s`, pos.x, pos.y + baseR + 10 * iconScale);
      ctx.fillText(`${Math.ceil(remain)}s`, pos.x, pos.y + baseR + 10 * iconScale);
      ctx.restore();
    }

    // 5. 飞行中道具轨迹与爆闪/高爆波纹
    for (const gt of round.grenadeTracks) {
      const pts = gt.points;
      if (pts.length < 2) continue;
      const start = pts[0][0];
      const end = pts[pts.length - 1][0];
      if (currentTick < start || currentTick > end + 24) continue;

      const visiblePts = pts.filter((pt) => pt[0] <= currentTick);
      if (visiblePts.length >= 2) {
        if (strictLayerFilter && !matchesActiveLayer(visiblePts[visiblePts.length - 1][3])) {
          continue;
        }
        const gColor =
          gt.type === 'smoke'
            ? '#cbd5e1'
            : gt.type === 'molotov'
              ? '#fb923c'
              : gt.type === 'he'
                ? '#f87171'
                : gt.type === 'flash'
                  ? '#fef08a'
                  : '#94a3b8';
        ctx.save();
        ctx.strokeStyle = teamColor(gt.throwerTeam);
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        visiblePts.forEach((pt, idx) => {
          const rp = worldToRadar(pt[1], pt[2], meta);
          if (idx === 0) ctx.moveTo(rp.x, rp.y);
          else ctx.lineTo(rp.x, rp.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        if (currentTick <= end + 8) {
          const head = visiblePts[visiblePts.length - 1];
          const hp = worldToRadar(head[1], head[2], meta);
          ctx.globalAlpha = 1;
          ctx.fillStyle = gColor;
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, 4.5 * iconScale, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    for (const d of round.detonates) {
      const age = currentTick - d.tick;
      if (age < 0 || age > 40) continue;
      if (strictLayerFilter && !matchesActiveLayer(d.z)) continue;
      const p = age / 40;
      const pos = worldToRadar(d.x, d.y, meta);
      const maxR = d.type === 'he' ? 68 : 48;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = d.type === 'he' ? '#ef4444' : '#fef08a';
      ctx.lineWidth = d.type === 'he' ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 8 + maxR * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = d.type === 'he' ? 'rgba(239,68,68,0.28)' : 'rgba(254,249,195,0.38)';
      ctx.fill();
      ctx.restore();
    }

    // 6. 开火弹道射线
    if (settings.showTracers) {
      for (const f of round.fires) {
        const age = currentTick - f.tick;
        if (age < 0 || age > 10) continue;
        const pInfo = playersList.find((pl) => pl.idx === f.playerIdx);
        if (pInfo && !canSeeTeam(pInfo.teamNum)) continue;
        if (strictLayerFilter && pInfo && !matchesActiveLayer(pInfo.z)) continue;

        const start = worldToRadar(f.x, f.y, meta);
        const rad = yawToCanvasRad(f.yaw);
        const len = f.weapon.includes('awp') ? 220 : 120;
        ctx.save();
        ctx.globalAlpha = (1 - age / 10) * 0.85;
        ctx.strokeStyle = f.weapon.includes('awp') ? '#fef08a' : '#fde047';
        ctx.lineWidth = f.weapon.includes('awp') ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.moveTo(start.x + Math.cos(rad) * 10, start.y + Math.sin(rad) * 10);
        ctx.lineTo(start.x + Math.cos(rad) * len, start.y + Math.sin(rad) * len);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. 聚焦玩家历史移动轨迹（近 6 秒）+ 视野扇形 FOV Cone
    if (focusedPlayerIdx !== null) {
      const trailStartTick = currentTick - tr * 6;
      const trailPts: Array<{ x: number; y: number }> = [];
      for (const fr of round.frames) {
        if (fr.tick < trailStartTick) continue;
        if (fr.tick > currentTick) break;
        const tup = fr.players.find((tp) => tp[0] === focusedPlayerIdx);
        if (tup && (tup[7] & 1) !== 0 && tup[5] > 0) {
          if (strictLayerFilter && !matchesActiveLayer(tup[3])) continue;
          trailPts.push(worldToRadar(tup[1], tup[2], meta));
        }
      }
      const curFocused = playersList.find((p) => p.idx === focusedPlayerIdx && p.alive);
      if (curFocused && (!strictLayerFilter || matchesActiveLayer(curFocused.z))) {
        trailPts.push(worldToRadar(curFocused.x, curFocused.y, meta));
      }
      if (trailPts.length >= 2) {
        ctx.save();
        const fc = curFocused ? teamColor(curFocused.teamNum) : '#38bdf8';
        ctx.strokeStyle = fc;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < trailPts.length; i++) {
          ctx.globalAlpha = (i / trailPts.length) * 0.7;
          ctx.beginPath();
          ctx.moveTo(trailPts[i - 1].x, trailPts[i - 1].y);
          ctx.lineTo(trailPts[i].x, trailPts[i].y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 8. 存活玩家绘制
    const bombState = getBombState(round, playersList, currentTick, tr);
    for (const p of playersList) {
      if (!p.alive) continue;
      if (!canSeeTeam(p.teamNum)) continue;

      const info = replay.players[p.idx];
      if (!info) continue;

      const pos = worldToRadar(p.x, p.y, meta);
      const rad = yawToCanvasRad(p.yaw);
      const color = teamColor(p.teamNum);
      const isFocused = focusedPlayerIdx === p.idx;
      const r = (isFocused ? 14 : 11.5) * iconScale;
      const isLower = isLowerZ(p.z);
      const onOtherLayer =
        meta.hasLowerLayer &&
        ((activeLayer === 'lower' && !isLower) || (activeLayer === 'default' && isLower));
      if (strictLayerFilter && onOtherLayer) continue;
      const layerDim = !strictLayerFilter && onOtherLayer;

      ctx.save();
      if (layerDim) ctx.globalAlpha = 0.35;

      // 聚焦玩家：视野扇形 + 脉冲外环
      if (isFocused) {
        const coneLen = 180;
        const halfFov = (34 * Math.PI) / 180;
        const grad = ctx.createRadialGradient(pos.x, pos.y, r, pos.x, pos.y, coneLen);
        grad.addColorStop(0, p.teamNum === 3 ? 'rgba(91,155,213,0.42)' : 'rgba(230,168,50,0.42)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        ctx.arc(pos.x, pos.y, coneLen, rad - halfFov, rad + halfFov);
        ctx.closePath();
        ctx.fill();

        const pulseR = r + 6 + Math.sin(Date.now() * 0.008) * 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 开镜细瞄准线
      if (p.scoped) {
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        ctx.lineTo(pos.x + Math.cos(rad) * 260, pos.y + Math.sin(rad) * 260);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 朝向尖角（水滴形指示器）
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(rad);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(r * 1.48, 0);
      ctx.lineTo(r * 0.5, -r * 0.72);
      ctx.lineTo(r * 0.5, r * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0b0e14';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // 圆形主体（头像模式或战术箭头圆点）
      const avImg = avatarCacheRef.current.get(p.idx);
      if (settings.showAvatarsOnMap && avImg && avImg.complete && avImg.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(avImg, pos.x - r, pos.y - r, r * 2, r * 2);
        ctx.restore();
        ctx.strokeStyle = isFocused ? '#ffffff' : color;
        ctx.lineWidth = isFocused ? 3 : 2.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isFocused ? '#ffffff' : '#0b0e14';
        ctx.lineWidth = isFocused ? 2.5 : 1.8;
        ctx.stroke();
        // 内白点（致盲时增大发光）
        ctx.fillStyle = p.flashSec > 0.3 ? '#fef9c3' : '#ffffff';
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, p.flashSec > 0.3 ? r * 0.55 : r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // 致盲光环
      if (p.flashSec > 0.3) {
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 下包 / 拆包实时进度弧环
      if (activeBombAct && activeBombAct.playerIdx === p.idx) {
        const ringR = r + 7;
        const arcColor = activeBombAct.type === 'plant' ? '#f97316' : '#38bdf8';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = arcColor;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(
          pos.x,
          pos.y,
          ringR,
          -Math.PI / 2,
          -Math.PI / 2 + activeBombAct.progress * Math.PI * 2
        );
        ctx.stroke();

        ctx.fillStyle = arcColor;
        ctx.font = `800 ${Math.round(10 * iconScale)}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(11,14,20,0.95)';
        const actText = `${activeBombAct.type === 'plant' ? '下包' : '拆包'} ${activeBombAct.remainingSec.toFixed(1)}s`;
        ctx.strokeText(actText, pos.x, pos.y + ringR + 11);
        ctx.fillText(actText, pos.x, pos.y + ringR + 11);
      }

      // C4 携带者标记
      if (bombState.status === 'carried' && bombState.carrierIdx === p.idx) {
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.font = `900 ${Math.round(10 * iconScale)}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        ctx.strokeText('C4', pos.x + r + 10, pos.y + 4);
        ctx.fillText('C4', pos.x + r + 10, pos.y + 4);
      }

      // 名字与玩家头顶 CS2 原版武器剪影图标（+ 实时弹药数）
      if (settings.showNames || settings.showWeapons) {
        const activeRaw = replay.weapons[p.activeWeaponIdx] || '';
        const wName = shortWeaponName(activeRaw);
        const iconKey = weaponToCs2IconKey(activeRaw);
        const wSprite = settings.showWeapons ? getWeaponSprite(iconKey) : null;
        const maxClip = getWeaponMaxClip(activeRaw);
        const reloading = isPlayerReloading(
          round,
          p.idx,
          currentTick,
          tr,
          p.ammo,
          maxClip
        );

        const yBase = pos.y - r - 8;
        ctx.textAlign = 'center';
        if (settings.showNames) {
          ctx.font = `${isFocused ? '800' : '600'} ${Math.round((isFocused ? 13 : 11.5) * iconScale)}px Inter, sans-serif`;
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(11, 14, 20, 0.92)';
          ctx.strokeText(info.name, pos.x, yBase);
          ctx.fillStyle = isFocused ? '#ffffff' : p.teamNum === 3 ? '#bfdbfe' : '#fde68a';
          ctx.fillText(info.name, pos.x, yBase);
        }

        if (settings.showWeapons && (wSprite || wName)) {
          const iconBottomY = settings.showNames ? yBase - 13 * iconScale : yBase - 2;
          const ammoText = reloading ? '↻' : p.ammo >= 0 ? String(p.ammo) : '';
          const ammoColor = reloading
            ? '#fcd34d'
            : p.ammo === 0
              ? '#fb7185'
              : '#f8fafc';

          if (wSprite) {
            const natW = wSprite.natW;
            const natH = wSprite.natH;
            const targetH = (isFocused ? 16 : 13.5) * iconScale;
            const maxW = (isFocused ? 46 : 38) * iconScale;
            let drawH = targetH;
            let drawW = (natW / natH) * drawH;
            if (drawW > maxW) {
              drawW = maxW;
              drawH = (natH / natW) * drawW;
            }
            const spriteScale = drawH / natH;
            const padDraw = wSprite.pad * spriteScale;

            let ammoW = 0;
            const gap = ammoText ? 4 * iconScale : 0;
            if (ammoText) {
              ctx.font = `800 ${Math.round(9.5 * iconScale)}px JetBrains Mono, monospace`;
              ammoW = ctx.measureText(ammoText).width;
            }
            const totalW = drawW + gap + ammoW;
            const startX = pos.x - totalW / 2;

            // 直接绘制预烘焙带阴影的位图精灵，零 shadowBlur / 零 SVG 矢量重栅格化
            ctx.drawImage(
              wSprite.canvas,
              startX - padDraw,
              iconBottomY - drawH - padDraw,
              drawW + padDraw * 2,
              drawH + padDraw * 2
            );

            if (ammoText) {
              ctx.save();
              ctx.font = `800 ${Math.round(9.5 * iconScale)}px JetBrains Mono, monospace`;
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.lineWidth = 3;
              ctx.strokeStyle = 'rgba(11, 14, 20, 0.95)';
              const tx = startX + drawW + gap;
              const ty = iconBottomY - drawH / 2 + 0.5;
              ctx.strokeText(ammoText, tx, ty);
              ctx.fillStyle = ammoColor;
              ctx.fillText(ammoText, tx, ty);
              ctx.restore();
            }
          } else if (wName) {
            const weaponLabel = ammoText ? `${wName} · ${ammoText}` : wName;
            ctx.font = `700 ${Math.round(9.5 * iconScale)}px JetBrains Mono, monospace`;
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(11, 14, 20, 0.92)';
            ctx.strokeText(weaponLabel, pos.x, iconBottomY);
            ctx.fillStyle = ammoColor;
            ctx.fillText(weaponLabel, pos.x, iconBottomY);
          }
        }
      }

      ctx.restore();
    }

    // 9. C4 炸弹（掉落 / 已安放 / 已爆炸）
    if (
      bombState.status === 'dropped' &&
      (bombState.x !== 0 || bombState.y !== 0) &&
      (!strictLayerFilter || matchesActiveLayer(bombState.z))
    ) {
      const bp = worldToRadar(bombState.x, bombState.y, meta);
      ctx.save();
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.fillRect(bp.x - 10, bp.y - 7, 20, 14);
      ctx.strokeRect(bp.x - 10, bp.y - 7, 20, 14);
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 9px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('C4', bp.x, bp.y + 0.5);
      ctx.restore();
    } else if (
      bombState.status === 'planted' &&
      (bombState.x !== 0 || bombState.y !== 0) &&
      (!strictLayerFilter || matchesActiveLayer(bombState.z))
    ) {
      const bp = worldToRadar(bombState.x, bombState.y, meta);
      const remain = bombState.remainingSec ?? 0;
      const pulse = 18 + Math.sin(Date.now() * (remain < 10 ? 0.02 : 0.009)) * 8;
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fee2e2';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 12px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(remain)), bp.x, bp.y + 0.5);
      ctx.restore();
    } else if (
      bombState.status === 'exploded' &&
      (bombState.x !== 0 || bombState.y !== 0) &&
      (!strictLayerFilter || matchesActiveLayer(bombState.z))
    ) {
      const bp = worldToRadar(bombState.x, bombState.y, meta);
      ctx.save();
      const grad = ctx.createRadialGradient(bp.x, bp.y, 10, bp.x, bp.y, 140);
      grad.addColorStop(0, 'rgba(239, 68, 68, 0.65)');
      grad.addColorStop(0.5, 'rgba(249, 115, 22, 0.35)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, 140, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 10. 战术画笔层
    for (const stroke of strokesRef.current) {
      if (stroke.points.length === 0) continue;
      ctx.save();
      const lw = 4 / Math.sqrt(cam.zoom);
      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.fillStyle = stroke.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, lw / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        stroke.points.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  };

  drawFrameRef.current = drawFrame;

  // 订阅 60fps 帧 tick，直绘 Canvas 不走 React setState
  useEffect(() => {
    if (!subscribeTick) return;
    return subscribeTick((nextTick) => {
      drawFrameRef.current(nextTick);
    });
  }, [subscribeTick]);

  // 非 tick 状态变更或暂停状态下交互/重绘
  useEffect(() => {
    drawFrameRef.current(tickRef ? tickRef.current : currentTick);
  }, [
    replay,
    round,
    currentTick,
    tickRef,
    activeBombAction,
    players,
    activeLayer,
    povFilter,
    focusedPlayerIdx,
    settings,
    strictLayerFilter,
    radarLoaded,
    radarRevision,
    iconRevision,
    renderVersion,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawMode) {
      if (e.button === 2) {
        strokesRef.current.pop();
        requestRedraw();
        return;
      }
      if (e.button !== 0) return;
      drawingRef.current = true;
      const pt = screenToRadar(e.clientX, e.clientY);
      strokesRef.current.push({ points: [pt], color: drawColor });
      requestRedraw();
      (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
      return;
    }

    dragRef.current = {
      active: true,
      moved: false,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawMode && drawingRef.current) {
      const pt = screenToRadar(e.clientX, e.clientY);
      const cur = strokesRef.current[strokesRef.current.length - 1];
      if (cur) {
        cur.points.push(pt);
        requestRedraw();
      }
      return;
    }

    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragRef.current.moved = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const baseScale = Math.min(rect.width, rect.height) / RADAR_SIZE;
    const totalScale = baseScale * camRef.current.zoom;
    camRef.current.x -= dx / totalScale;
    camRef.current.y -= dy / totalScale;
    targetCamRef.current = { ...camRef.current };
    requestRedraw();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawMode) {
      drawingRef.current = false;
      requestRedraw();
      return;
    }
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      // 单击检测：命中雷达上的存活玩家则聚焦/取消聚焦
      const pt = screenToRadar(e.clientX, e.clientY);
      let hitIdx: number | null = null;
      let bestDist = 24 * (settings.iconScale || 1);
      for (const p of lastPlayersRef.current) {
        if (!p.alive) continue;
        const rp = worldToRadar(p.x, p.y, replay.mapMeta);
        const dist = Math.hypot(rp.x - pt.x, rp.y - pt.y);
        if (dist < bestDist) {
          bestDist = dist;
          hitIdx = p.idx;
        }
      }
      if (hitIdx !== null) {
        onSelectPlayer(focusedPlayerIdx === hitIdx ? null : hitIdx);
      } else {
        onTogglePlay();
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    const nextZoom = Math.max(0.85, Math.min(4.2, camRef.current.zoom * zoomFactor));
    camRef.current.zoom = nextZoom;
    targetCamRef.current.zoom = nextZoom;
    requestRedraw();
  };

  const handleDoubleClick = () => {
    camRef.current = { x: 512, y: 512, zoom: 1 };
    targetCamRef.current = { x: 512, y: 512, zoom: 1 };
    requestRedraw();
  };

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none overflow-hidden bg-[#0a0e16]"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          drawingRef.current = false;
          dragRef.current.active = false;
        }}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        className={`h-full w-full touch-none ${drawMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {layerBadge && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-slate-700/80 bg-slate-950/90 px-2.5 py-1 font-mono text-[11px] font-bold tracking-wider text-slate-100 shadow-lg">
          {layerBadge}
        </div>
      )}

      {!playing && !drawMode && !hidePauseOverlay && (
        <button
          type="button"
          onClick={onTogglePlay}
          className="pointer-events-auto absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-slate-950/80 text-white shadow-2xl ring-2 ring-white/30 transition hover:scale-110 hover:bg-[#5B9BD5]/90"
          title="播放 / 暂停 (Space)"
        >
          <Play className="ml-1 h-7 w-7 fill-current" />
        </button>
      )}
    </div>
  );
}
