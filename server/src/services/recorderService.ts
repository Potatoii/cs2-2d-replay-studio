import { spawn, type ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { EXPORTS_DIR, ensureDataDirs, loadJobs, saveJobs } from '../config';
import type {
  ExportJob,
  ExportRequest,
  GsiLiveState,
  ParsedDemo,
  RecordEngine,
  VideoEncoder,
} from '../types';
import { cs2Controller, type Cs2SessionPaths } from './cs2Controller';
import { detectEnvironment } from './envDetector';
import { gsiService } from './gsiService';

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_').slice(0, 48);
}

function getEncoderArgs(
  encoder: VideoEncoder,
  quality: 'high' | 'balanced' | 'compact'
): string[] {
  if (encoder === 'h264_nvenc') {
    const cq = quality === 'high' ? '18' : quality === 'compact' ? '26' : '22';
    return ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', cq, '-b:v', '0'];
  }
  if (encoder === 'h264_amf') {
    const qp = quality === 'high' ? '18' : quality === 'compact' ? '26' : '22';
    return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', qp, '-qp_p', qp];
  }
  if (encoder === 'h264_qsv') {
    const gq = quality === 'high' ? '18' : quality === 'compact' ? '26' : '22';
    return ['-c:v', 'h264_qsv', '-global_quality', gq];
  }
  const crf = quality === 'high' ? '17' : quality === 'compact' ? '25' : '21';
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class RecorderService extends EventEmitter {
  private jobs: ExportJob[] = [];
  private activeJobId: string | null = null;
  private ffmpegProc: ChildProcess | null = null;
  private stopRequested = false;
  private savePartialRequested = true;
  private sizePollTimer: NodeJS.Timeout | null = null;
  private sessionPaths: Cs2SessionPaths | null = null;

  constructor() {
    super();
    ensureDataDirs();
    const persisted = loadJobs();
    // 服务重启后把遗留的非终态任务标为失败
    this.jobs = persisted.map((job) => {
      if (
        ['queued', 'preparing', 'launching_cs2', 'loading_demo', 'locking_pov', 'recording', 'encoding'].includes(
          job.status
        )
      ) {
        return {
          ...job,
          status: 'failed',
          statusMessage: '服务重启导致任务中断',
          error: '服务重启导致任务中断',
        };
      }
      return job;
    });
    saveJobs(this.jobs);
  }

  public getJobs(): ExportJob[] {
    return this.jobs;
  }

  public getJob(id: string): ExportJob | undefined {
    return this.jobs.find((j) => j.id === id);
  }

  public deleteJob(id: string): boolean {
    if (this.activeJobId === id) {
      throw new Error('无法删除正在录制中的任务，请先停止录制');
    }
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx === -1) return false;
    const [job] = this.jobs.splice(idx, 1);
    if (job.outputFilePath && fs.existsSync(job.outputFilePath)) {
      try {
        fs.unlinkSync(job.outputFilePath);
      } catch {
        // ignore
      }
    }
    this.persistAndBroadcast(job, true);
    return true;
  }

  public createAndStartJob(demo: ParsedDemo, req: ExportRequest): ExportJob {
    if (this.activeJobId) {
      throw new Error('当前已有正在执行的录像任务，请等待完成或先停止当前任务');
    }

    const env = detectEnvironment();
    if (!env.cs2Found || !env.cs2GameDir) {
      throw new Error('未检测到 CS2 安装路径，请在右上角「环境设置」中配置 cs2.exe 路径');
    }
    if (!env.ffmpegFound) {
      throw new Error('未检测到 FFmpeg，请在右上角「环境设置」中配置 ffmpeg 路径');
    }

    const player =
      demo.teams.ct.find((p) => p.steamid === req.playerSteamId) ||
      demo.teams.t.find((p) => p.steamid === req.playerSteamId);
    if (!player) {
      throw new Error('未在该 Demo 中找到指定玩家');
    }

    const engine: RecordEngine = req.engine || env.config.defaultEngine || 'cs2_ffmpeg';
    if (engine === 'hlae' && !env.hlaeFound) {
      throw new Error('未检测到 HLAE.exe，请在「环境设置」中指定 HLAE 路径，或切换为默认录制引擎');
    }

    const encoder: VideoEncoder =
      req.encoder && req.encoder !== 'auto'
        ? req.encoder
        : env.config.defaultEncoder !== 'auto'
          ? env.config.defaultEncoder
          : env.recommendedEncoder;

    const totalRounds = Math.max(1, demo.totalRounds || demo.rounds.length || 24);
    const startRound =
      req.mode === 'range'
        ? Math.max(1, Math.min(totalRounds, req.startRound || 1))
        : 1;
    const endRound =
      req.mode === 'range'
        ? Math.max(startRound, Math.min(totalRounds, req.endRound || totalRounds))
        : totalRounds;

    const selectedRounds = demo.rounds.filter(
      (r) => r.roundNumber >= startRound && r.roundNumber <= endRound
    );
    const estimatedSeconds =
      req.mode === 'full'
        ? Math.round(demo.durationSeconds)
        : Math.max(
            60,
            Math.round(
              selectedRounds.reduce((sum, r) => sum + (r.durationSeconds || 95), 0)
            )
          );

    const id = uuidv4().slice(0, 8);
    const timestamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const rangeTag = req.mode === 'full' ? 'FULL' : `R${startRound}-R${endRound}`;
    const outputFileName = `${sanitizeFileName(demo.mapName)}_${sanitizeFileName(player.name)}_${rangeTag}_${timestamp}.mp4`;
    const outputFilePath = path.join(EXPORTS_DIR, outputFileName);

    const job: ExportJob = {
      id,
      demoId: demo.id,
      demoFileName: demo.fileName,
      mapName: demo.mapName,
      playerSteamId: player.steamid,
      playerName: player.name,
      playerSide: player.initialSide,
      playerAvatarUrl: player.avatarUrl,
      mode: req.mode,
      startRound,
      endRound,
      totalRounds,
      width: req.width || 1920,
      height: req.height || 1080,
      fps: req.fps || 60,
      encoder,
      engine,
      audioDevice:
        typeof req.audioDevice === 'string'
          ? req.audioDevice
          : env.config.defaultAudioDevice || '',
      showXray: Boolean(req.showXray),
      cleanHud: Boolean(req.cleanHud),
      quality: req.quality || 'balanced',
      status: 'preparing',
      statusMessage: '正在准备录像环境...',
      progress: 2,
      createdAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      recordedSeconds: 0,
      estimatedSeconds,
      outputFileName,
      outputFilePath,
      outputFileSize: 0,
      logs: [],
    };

    this.jobs.unshift(job);
    this.activeJobId = job.id;
    this.stopRequested = false;
    this.savePartialRequested = true;
    this.persistAndBroadcast(job);

    // 异步执行录制流程
    void this.runJob(job, demo, env).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      this.appendLog(job, `任务失败: ${msg}`);
      job.status = this.stopRequested && !this.savePartialRequested ? 'cancelled' : 'failed';
      job.statusMessage = msg;
      job.error = msg;
      job.completedAt = new Date().toISOString();
      this.cleanupSession();
      this.activeJobId = null;
      this.persistAndBroadcast(job);
    });

    return job;
  }

  public stopJob(id: string, savePartial = true): ExportJob {
    const job = this.getJob(id);
    if (!job) throw new Error('任务不存在');
    if (this.activeJobId !== id) {
      throw new Error('该任务当前未在执行中');
    }

    this.stopRequested = true;
    this.savePartialRequested = savePartial;
    this.appendLog(job, savePartial ? '收到停止指令，正在优雅封包保存已录制视频...' : '收到取消指令，正在终止录制...');
    job.statusMessage = savePartial ? '正在封包保存当前录像...' : '正在取消任务...';
    this.persistAndBroadcast(job);

    if (this.ffmpegProc && this.ffmpegProc.stdin && !this.ffmpegProc.stdin.destroyed) {
      try {
        this.ffmpegProc.stdin.write('q\n');
      } catch {
        // ignore
      }
    }
    cs2Controller.quitGracefully();
    return job;
  }

  private appendLog(job: ExportJob, message: string): void {
    const ts = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    job.logs.push(`[${ts}] ${message}`);
    if (job.logs.length > 80) {
      job.logs.splice(0, job.logs.length - 80);
    }
  }

  private persistAndBroadcast(job: ExportJob, deleted = false): void {
    saveJobs(this.jobs);
    this.emit('jobUpdate', { type: deleted ? 'deleted' : 'update', job, jobs: this.jobs });
  }

  private cleanupSession(): void {
    if (this.sizePollTimer) {
      clearInterval(this.sizePollTimer);
      this.sizePollTimer = null;
    }
    this.ffmpegProc = null;
    if (this.sessionPaths) {
      cs2Controller.cleanup(this.sessionPaths);
      this.sessionPaths = null;
    }
  }

  private async runJob(
    job: ExportJob,
    demo: ParsedDemo,
    env: ReturnType<typeof detectEnvironment>
  ): Promise<void> {
    if (job.engine === 'hlae') {
      await this.runHlaeJob(job, demo, env);
      return;
    }
    if (job.engine === 'cs2_startmovie') {
      await this.runStartmovieJob(job, demo, env);
      return;
    }
    await this.runCs2FfmpegJob(job, demo, env);
  }

  private async runCs2FfmpegJob(
    job: ExportJob,
    demo: ParsedDemo,
    env: ReturnType<typeof detectEnvironment>
  ): Promise<void> {
    gsiService.resetSession();
    const paths = cs2Controller.preparePaths(env.cs2Path, env.cs2GameDir, job.id);
    this.sessionPaths = paths;

    this.appendLog(job, `暂存 Demo 到 ${paths.demoDestPath}`);
    cs2Controller.stageDemo(demo.filePath, paths);
    cs2Controller.writeGsiConfig(paths);
    cs2Controller.writeStartConfig(paths, job);

    job.status = 'launching_cs2';
    job.statusMessage = '正在启动 CS2 并加载 Demo...';
    job.progress = 8;
    this.persistAndBroadcast(job);

    let demoEndedByConsole = false;
    let demoLoadedByConsole = false;
    const cs2Proc = cs2Controller.launchCs2(paths, job, (line) => {
      if (line.includes('Playing demo from') || line.includes('CNetworkGameClient::ProcessClassInfo')) {
        demoLoadedByConsole = true;
        this.appendLog(job, `CS2: ${line.slice(0, 120)}`);
      }
      if (line.includes('Demo playback finished') || line.includes('End of demo')) {
        demoEndedByConsole = true;
        this.appendLog(job, `检测到 Demo 回放结束: ${line.slice(0, 120)}`);
      }
    });

    // 等待 CS2 加载 Demo（最长 120 秒）
    let demoLoaded = false;
    const onDemoLoaded = () => {
      demoLoaded = true;
    };
    gsiService.once('demoLoaded', onDemoLoaded);

    job.status = 'loading_demo';
    job.statusMessage = '等待 CS2 载入比赛与 GSI 连接...';
    job.progress = 12;
    this.persistAndBroadcast(job);

    const loadStart = Date.now();
    while (!demoLoaded && !demoLoadedByConsole && !this.stopRequested) {
      if (cs2Proc.exitCode !== null) {
        throw new Error('CS2 进程在加载 Demo 前已退出');
      }
      if (Date.now() - loadStart > 120_000) {
        throw new Error('等待 CS2 加载 Demo 超时（120s），请确认 Steam 已登录且 Demo 文件有效');
      }
      await sleep(800);
    }
    gsiService.off('demoLoaded', onDemoLoaded);

    if (this.stopRequested && !this.savePartialRequested) {
      cs2Controller.forceKill();
      throw new Error('用户取消了录制');
    }

    // 若选择了回合范围，跳转到起始回合附近
    if (job.mode === 'range' && job.startRound > 1) {
      const targetRound = demo.rounds.find((r) => r.roundNumber === job.startRound);
      if (targetRound && targetRound.freezeEndTick > 0) {
        const gotoTick = Math.max(1, targetRound.freezeEndTick - 256);
        this.appendLog(job, `跳转到第 ${job.startRound} 回合 (tick ${gotoTick})`);
        cs2Controller.executeCommands([`demo_gototick ${gotoTick}`, 'spec_mode 4'], 0);
        await sleep(3000);
      }
    }

    // 锁定目标玩家第一视角
    job.status = 'locking_pov';
    job.statusMessage = `正在锁定 ${job.playerName} 的第一视角...`;
    job.progress = 16;
    this.persistAndBroadcast(job);

    let lastLockAttempt = 0;
    let attemptIndex = 0;
    let matchFinishedByGsi = false;

    const tryLockTarget = (state: GsiLiveState) => {
      if (this.stopRequested) return;
      const locked = state.spectatingSteamId === job.playerSteamId;
      job.gsi = {
        currentRound: state.currentRound,
        scoreCt: state.scoreCt,
        scoreT: state.scoreT,
        mapPhase: state.mapPhase,
        spectatingName: state.spectatingName,
        spectatingSteamId: state.spectatingSteamId,
        lockedOnTarget: locked,
      };

      if (locked) return;
      const targetInfo = state.observerSlots[job.playerSteamId];
      // 目标玩家已阵亡时不强切（避免干扰观战），等下一回合复活自动锁回
      if (targetInfo && !targetInfo.alive) return;

      const now = Date.now();
      if (now - lastLockAttempt < 2000) return;
      lastLockAttempt = now;

      const safeName = job.playerName.replace(/"/g, '');
      const cmds: string[] = ['spec_mode 4'];
      if (targetInfo && targetInfo.slot !== null) {
        const slotA = targetInfo.slot;
        const slotB = slotA === 0 ? 10 : slotA;
        if (attemptIndex % 3 === 0) cmds.push(`spec_player ${slotA}`);
        else if (attemptIndex % 3 === 1) cmds.push(`spec_player ${slotB}`);
        else cmds.push(`spec_player_by_name "${safeName}"`);
      } else {
        cmds.push(`spec_player_by_name "${safeName}"`);
      }
      attemptIndex += 1;
      cs2Controller.executeCommands(cmds, 1500);
    };

    // 初始尝试一次锁定
    cs2Controller.executeCommands(
      ['spec_mode 4', `spec_player_by_name "${job.playerName.replace(/"/g, '')}"`],
      0
    );
    await sleep(1800);

    // 注册持续 GSI 闭环监听
    const onGsiUpdate = (state: GsiLiveState) => {
      tryLockTarget(state);
      if (state.mapPhase === 'gameover') {
        matchFinishedByGsi = true;
      }
      if (
        job.mode === 'range' &&
        state.currentRound > job.endRound &&
        state.roundPhase === 'freezetime'
      ) {
        matchFinishedByGsi = true;
      }
      // 根据回合更新进度
      if (job.status === 'recording') {
        const span = Math.max(1, job.endRound - job.startRound + 1);
        const doneRounds = Math.max(0, state.currentRound - job.startRound);
        const roundPct = Math.min(1, doneRounds / span);
        job.progress = Math.max(job.progress, Math.min(96, Math.round(18 + roundPct * 78)));
      }
    };
    gsiService.on('update', onGsiUpdate);

    // 启动 FFmpeg 实时硬件编码采集
    job.status = 'recording';
    job.statusMessage = `正在录制 ${job.playerName} 第一视角...`;
    job.progress = 18;
    const recordStartAt = Date.now();
    this.appendLog(job, `启动 FFmpeg (${job.encoder}, ${job.width}x${job.height} @ ${job.fps}fps)`);
    this.persistAndBroadcast(job);

    const ffmpegArgs: string[] = [
      '-hide_banner',
      '-y',
      '-f',
      'gdigrab',
      '-framerate',
      String(job.fps),
      '-draw_mouse',
      '0',
      '-i',
      'title=Counter-Strike 2',
    ];

    if (job.audioDevice) {
      ffmpegArgs.push('-f', 'dshow', '-i', `audio=${job.audioDevice}`);
    }

    ffmpegArgs.push(
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      ...getEncoderArgs(job.encoder, job.quality),
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(job.fps),
      '-movflags',
      '+faststart'
    );

    if (job.audioDevice) {
      ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
    }

    ffmpegArgs.push(job.outputFilePath);

    const ffmpeg = spawn(env.ffmpegPath, ffmpegArgs, {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });
    this.ffmpegProc = ffmpeg;

    let ffmpegStderrTail = '';
    ffmpeg.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      ffmpegStderrTail = (ffmpegStderrTail + text).slice(-1200);
    });

    const ffmpegDone = new Promise<number | null>((resolve) => {
      ffmpeg.on('close', (code) => resolve(code));
      ffmpeg.on('error', () => resolve(-1));
    });

    // 每秒推送录制的时长、文件大小与 GSI 实时状态
    this.sizePollTimer = setInterval(() => {
      job.recordedSeconds = Math.round((Date.now() - recordStartAt) / 1000);
      try {
        if (fs.existsSync(job.outputFilePath)) {
          job.outputFileSize = fs.statSync(job.outputFilePath).size;
        }
      } catch {
        // ignore
      }
      if (job.estimatedSeconds > 0) {
        const timePct = Math.min(96, Math.round(18 + (job.recordedSeconds / job.estimatedSeconds) * 78));
        job.progress = Math.max(job.progress, timePct);
      }
      this.persistAndBroadcast(job);
    }, 1000);

    // 等待结束条件
    while (!this.stopRequested && !matchFinishedByGsi && !demoEndedByConsole) {
      if (ffmpeg.exitCode !== null) break;
      if (cs2Proc.exitCode !== null) {
        this.appendLog(job, '检测到 CS2 已退出，正在收尾 FFmpeg...');
        break;
      }
      await sleep(1000);
    }

    gsiService.off('update', onGsiUpdate);
    if (this.sizePollTimer) {
      clearInterval(this.sizePollTimer);
      this.sizePollTimer = null;
    }

    // 优雅结束 FFmpeg 以写入完整的 MP4 moov atom
    job.status = 'encoding';
    job.statusMessage = '正在封装 MP4 视频索引并清理临时文件...';
    job.progress = 97;
    this.persistAndBroadcast(job);

    if (ffmpeg.exitCode === null && ffmpeg.stdin && !ffmpeg.stdin.destroyed) {
      try {
        ffmpeg.stdin.write('q\n');
      } catch {
        // ignore
      }
    }

    const exitCode = await Promise.race([
      ffmpegDone,
      sleep(15_000).then(() => {
        try {
          ffmpeg.kill();
        } catch {
          // ignore
        }
        return -1;
      }),
    ]);

    cs2Controller.quitGracefully();
    await sleep(1500);
    if (cs2Controller.isRunning()) {
      cs2Controller.forceKill();
    }

    this.cleanupSession();
    this.activeJobId = null;

    if (this.stopRequested && !this.savePartialRequested) {
      try {
        if (fs.existsSync(job.outputFilePath)) fs.unlinkSync(job.outputFilePath);
      } catch {
        // ignore
      }
      job.status = 'cancelled';
      job.statusMessage = '已取消录制并丢弃临时文件';
      job.completedAt = new Date().toISOString();
      this.persistAndBroadcast(job);
      return;
    }

    if (fs.existsSync(job.outputFilePath) && fs.statSync(job.outputFilePath).size > 10_000) {
      job.outputFileSize = fs.statSync(job.outputFilePath).size;
      job.recordedSeconds = Math.round((Date.now() - recordStartAt) / 1000);
      job.status = 'completed';
      job.statusMessage = this.stopRequested
        ? '已按用户请求停止并保存有效录像'
        : '录像导出完成，可在线预览或下载';
      job.progress = 100;
      job.completedAt = new Date().toISOString();
      this.appendLog(job, `导出完成: ${job.outputFileName} (${(job.outputFileSize / 1024 / 1024).toFixed(1)} MB)`);
      this.persistAndBroadcast(job);
    } else {
      throw new Error(
        `FFmpeg 未能生成有效 MP4（exitCode=${exitCode}）。${ffmpegStderrTail.slice(-240)}`
      );
    }
  }

  private async runStartmovieJob(
    job: ExportJob,
    demo: ParsedDemo,
    env: ReturnType<typeof detectEnvironment>
  ): Promise<void> {
    const paths = cs2Controller.preparePaths(env.cs2Path, env.cs2GameDir, job.id);
    this.sessionPaths = paths;
    const prefix = `cs2pov_mv_${job.id}`;
    const startRoundObj = demo.rounds.find((r) => r.roundNumber === job.startRound);
    const endRoundObj = demo.rounds.find((r) => r.roundNumber === job.endRound);
    const startTick = startRoundObj ? Math.max(1, startRoundObj.freezeEndTick - 128) : 1;
    const endTick = endRoundObj ? endRoundObj.endTick + 128 : demo.totalTicks;

    cs2Controller.stageDemo(demo.filePath, paths);
    cs2Controller.writeGsiConfig(paths);
    cs2Controller.writeStartConfig(paths, job, { startmoviePrefix: prefix });

    const startScript = [
      '// startmovie mode',
      'sv_cheats 1',
      'spec_mode 4',
      `spec_show_xray ${job.showXray ? 1 : 0}`,
      `cl_draw_only_deathnotices ${job.cleanHud ? 1 : 0}`,
      `host_framerate ${job.fps}`,
      `bind "F11" "exec cs2pov_cmd.cfg"`,
      `playdemo "${paths.demoRelativePath}"`,
    ];
    fs.writeFileSync(paths.startCfgPath, startScript.join('\r\n') + '\r\n', 'utf-8');

    job.status = 'launching_cs2';
    job.statusMessage = '正在以原生 startmovie 模式启动 CS2...';
    job.progress = 10;
    this.persistAndBroadcast(job);

    let demoLoaded = false;
    let demoEnded = false;
    gsiService.resetSession();
    const onLoad = () => {
      demoLoaded = true;
    };
    gsiService.once('demoLoaded', onLoad);

    const cs2Proc = cs2Controller.launchCs2(paths, job, (line) => {
      if (line.includes('Demo playback finished') || line.includes('End of demo')) {
        demoEnded = true;
      }
    });

    const loadStart = Date.now();
    while (!demoLoaded && !this.stopRequested) {
      if (cs2Proc.exitCode !== null) throw new Error('CS2 在载入 Demo 前退出');
      if (Date.now() - loadStart > 120_000) throw new Error('等待 CS2 载入 Demo 超时');
      await sleep(800);
    }
    gsiService.off('demoLoaded', onLoad);

    job.status = 'recording';
    job.statusMessage = '正在通过 startmovie 导出原生序列帧与音频...';
    job.progress = 25;
    this.appendLog(job, `目标 Tick 范围: ${startTick} -> ${endTick}`);
    this.persistAndBroadcast(job);

    cs2Controller.executeCommands(
      [
        `demo_gototick ${startTick}`,
        'spec_mode 4',
        `spec_player_by_name "${job.playerName.replace(/"/g, '')}"`,
        `startmovie "${prefix}" tga wav`,
      ],
      0
    );

    const maxWaitStart = Date.now();
    while (!this.stopRequested && !demoEnded) {
      if (cs2Proc.exitCode !== null) break;
      const st = gsiService.getLiveState(job.playerSteamId);
      if (st.mapPhase === 'gameover' || (job.mode === 'range' && st.currentRound > job.endRound)) {
        break;
      }
      if (Date.now() - maxWaitStart > 6 * 3600 * 1000) break;
      await sleep(1500);
    }

    cs2Controller.executeCommands(['endmovie', 'disconnect', 'quit'], 0);
    await sleep(2500);
    if (cs2Controller.isRunning()) cs2Controller.forceKill();

    // 合成 TGA 序列 + WAV
    job.status = 'encoding';
    job.statusMessage = '正在自动识别序列帧并使用 FFmpeg 合成 MP4...';
    job.progress = 85;
    this.persistAndBroadcast(job);

    const allFiles = fs.readdirSync(paths.csgoDir);
    const tgaFiles = allFiles.filter((f) => f.startsWith(prefix) && f.toLowerCase().endsWith('.tga')).sort();
    if (tgaFiles.length === 0) {
      throw new Error('未在 game/csgo/ 中找到 startmovie 生成的 TGA 序列帧');
    }

    const sampleName = tgaFiles[0];
    const padMatch = sampleName.match(new RegExp(`^${prefix}(\\d+)\\.tga$`, 'i'));
    const padLen = padMatch ? padMatch[1].length : 4;
    const inputPattern = path.join(paths.csgoDir, `${prefix}%0${padLen}d.tga`);
    const wavPath = path.join(paths.csgoDir, `${prefix}.wav`);

    const ffArgs = [
      '-hide_banner',
      '-y',
      '-framerate',
      String(job.fps),
      '-i',
      inputPattern,
    ];
    if (fs.existsSync(wavPath)) {
      ffArgs.push('-i', wavPath);
    }
    ffArgs.push(
      ...getEncoderArgs(job.encoder, job.quality),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart'
    );
    if (fs.existsSync(wavPath)) {
      ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
    }
    ffArgs.push(job.outputFilePath);

    await new Promise<void>((resolve, reject) => {
      const proc = spawn(env.ffmpegPath, ffArgs, { windowsHide: true, stdio: 'ignore' });
      this.ffmpegProc = proc;
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg 合成 TGA 失败 (code=${code})`));
      });
      proc.on('error', reject);
    });

    // 清理 TGA / WAV 临时文件
    for (const f of tgaFiles) {
      try {
        fs.unlinkSync(path.join(paths.csgoDir, f));
      } catch {
        // ignore
      }
    }
    if (fs.existsSync(wavPath)) {
      try {
        fs.unlinkSync(wavPath);
      } catch {
        // ignore
      }
    }

    this.cleanupSession();
    this.activeJobId = null;

    job.outputFileSize = fs.statSync(job.outputFilePath).size;
    job.status = 'completed';
    job.statusMessage = '原生 startmovie 序列帧合成完成';
    job.progress = 100;
    job.completedAt = new Date().toISOString();
    this.persistAndBroadcast(job);
  }

  private async runHlaeJob(
    job: ExportJob,
    demo: ParsedDemo,
    env: ReturnType<typeof detectEnvironment>
  ): Promise<void> {
    const paths = cs2Controller.preparePaths(env.cs2Path, env.cs2GameDir, job.id);
    this.sessionPaths = paths;
    const startRoundObj = demo.rounds.find((r) => r.roundNumber === job.startRound);
    const endRoundObj = demo.rounds.find((r) => r.roundNumber === job.endRound);
    const startTick = startRoundObj ? Math.max(1, startRoundObj.freezeEndTick) : 64;
    const endTick = endRoundObj ? endRoundObj.endTick + 64 : demo.totalTicks;

    cs2Controller.stageDemo(demo.filePath, paths);
    cs2Controller.writeGsiConfig(paths);
    cs2Controller.writeHlaeStartConfig(
      paths,
      job,
      startTick,
      endTick,
      env.ffmpegPath,
      job.outputFilePath
    );

    job.status = 'recording';
    job.statusMessage = '正在通过 HLAE mirv_streams 离线直出 MP4...';
    job.progress = 20;
    this.persistAndBroadcast(job);

    const hlaeProc = cs2Controller.launchWithHlae(env.hlaePath, paths, job, (line) => {
      if (line.includes('mirv_') || line.includes('Playing demo')) {
        this.appendLog(job, line.slice(0, 120));
      }
    });

    await new Promise<void>((resolve) => {
      hlaeProc.on('exit', () => resolve());
    });

    this.cleanupSession();
    this.activeJobId = null;

    if (fs.existsSync(job.outputFilePath) && fs.statSync(job.outputFilePath).size > 10_000) {
      job.outputFileSize = fs.statSync(job.outputFilePath).size;
      job.status = 'completed';
      job.statusMessage = 'HLAE 离线渲染完成';
      job.progress = 100;
      job.completedAt = new Date().toISOString();
      this.persistAndBroadcast(job);
    } else {
      throw new Error('HLAE 进程已退出但未生成有效 MP4，请检查 HLAE 版本与 CS2 兼容性');
    }
  }
}

export const recorderService = new RecorderService();
