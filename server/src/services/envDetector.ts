import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadSettings } from '../config';
import type { EnvStatus, VideoEncoder } from '../types';

function runPowerShell(command: string, timeoutMs = 8000): string {
  if (process.platform !== 'win32') return '';
  try {
    return execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', command],
      { encoding: 'utf-8', timeout: timeoutMs, windowsHide: true }
    ).trim();
  } catch {
    return '';
  }
}

function detectSteamPath(): string {
  const regOut = runPowerShell(
    '(Get-ItemProperty -Path "HKCU:\\Software\\Valve\\Steam" -ErrorAction SilentlyContinue).SteamPath'
  );
  if (regOut && fs.existsSync(regOut)) {
    return path.normalize(regOut);
  }
  const candidates = [
    'D:\\Steam',
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'E:\\Steam',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

function parseLibraryFolders(steamPath: string): string[] {
  const libs = new Set<string>();
  if (steamPath) libs.add(path.normalize(steamPath));

  const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  if (fs.existsSync(vdfPath)) {
    try {
      const content = fs.readFileSync(vdfPath, 'utf-8');
      const regex = /"path"\s+"([^"]+)"/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(content)) !== null) {
        const libPath = match[1].replace(/\\\\/g, '\\');
        if (fs.existsSync(libPath)) {
          libs.add(path.normalize(libPath));
        }
      }
    } catch {
      // ignore parse errors
    }
  }
  return Array.from(libs);
}

function detectCs2Exe(steamPath: string): string {
  const libs = parseLibraryFolders(steamPath);
  for (const lib of libs) {
    const exe = path.join(
      lib,
      'steamapps',
      'common',
      'Counter-Strike Global Offensive',
      'game',
      'bin',
      'win64',
      'cs2.exe'
    );
    if (fs.existsSync(exe)) return exe;
  }

  const fallbacks = [
    'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
    'E:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
  ];
  for (const f of fallbacks) {
    if (fs.existsSync(f)) return f;
  }
  return '';
}

function getCs2GameDir(cs2ExePath: string): string {
  if (!cs2ExePath) return '';
  // .../game/bin/win64/cs2.exe -> .../game/csgo
  const normalized = path.normalize(cs2ExePath);
  const gameRoot = path.resolve(normalized, '..', '..', '..');
  const csgoDir = path.join(gameRoot, 'csgo');
  return fs.existsSync(csgoDir) ? csgoDir : '';
}

function detectFfmpeg(): string {
  const whereOut = runPowerShell(
    '(Get-Command ffmpeg -ErrorAction SilentlyContinue).Source'
  );
  if (whereOut && fs.existsSync(whereOut)) {
    return whereOut;
  }
  return '';
}

function getFfmpegVersion(ffmpegPath: string): string {
  if (!ffmpegPath) return '';
  try {
    const out = execFileSync(ffmpegPath, ['-version'], {
      encoding: 'utf-8',
      timeout: 5000,
      windowsHide: true,
    });
    const firstLine = out.split(/\r?\n/)[0] || '';
    const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
    return match ? match[1] : firstLine.slice(0, 40);
  } catch {
    return '';
  }
}

function detectEncoders(ffmpegPath: string): VideoEncoder[] {
  if (!ffmpegPath) return [];
  try {
    const out = execFileSync(ffmpegPath, ['-hide_banner', '-encoders'], {
      encoding: 'utf-8',
      timeout: 6000,
      windowsHide: true,
    });
    const all: VideoEncoder[] = ['h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264'];
    const found: VideoEncoder[] = [];
    for (const enc of all) {
      if (out.includes(` ${enc} `)) {
        // 对硬件编码器做一次极短的探测，确保驱动确实可用
        if (enc === 'libx264') {
          found.push(enc);
        } else {
          try {
            execFileSync(
              ffmpegPath,
              [
                '-hide_banner',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=c=black:s=256x256:d=0.1',
                '-frames:v',
                '1',
                '-c:v',
                enc,
                '-f',
                'null',
                '-',
              ],
              { timeout: 6000, windowsHide: true, stdio: 'ignore' }
            );
            found.push(enc);
          } catch {
            // 硬件编码器存在但当前显卡不可用，跳过
          }
        }
      }
    }
    return found.length > 0 ? found : ['libx264'];
  } catch {
    return ['libx264'];
  }
}

function detectAudioDevices(ffmpegPath: string): string[] {
  if (!ffmpegPath) return [];
  try {
    // ffmpeg -list_devices 会向 stderr 输出并常返回非零状态码
    const res = execFileSync(
      ffmpegPath,
      ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
      { encoding: 'utf-8', timeout: 6000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return parseDshowAudioDevices(res);
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string };
    return parseDshowAudioDevices(`${e.stderr || ''}\n${e.stdout || ''}`);
  }
}

function parseDshowAudioDevices(output: string): string[] {
  const devices: string[] = [];
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/"([^"]+)"\s*\(audio\)/i);
    if (match && match[1]) {
      devices.push(match[1]);
    }
  }
  return Array.from(new Set(devices));
}

function detectHlae(): string {
  const candidates = [
    'C:\\Program Files\\HLAE\\HLAE.exe',
    'C:\\Program Files (x86)\\HLAE\\HLAE.exe',
    'D:\\HLAE\\HLAE.exe',
    'D:\\Tools\\HLAE\\HLAE.exe',
    'C:\\HLAE\\HLAE.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

function getDiskFreeGB(targetDir: string): number {
  if (process.platform === 'win32') {
    const driveLetter = path.parse(targetDir).root.replace('\\', '').replace(':', '') || 'D';
    const out = runPowerShell(
      `[math]::Round((Get-PSDrive ${driveLetter} -ErrorAction SilentlyContinue).Free / 1GB, 1)`
    );
    const num = Number(out);
    return Number.isFinite(num) ? num : 0;
  }
  try {
    const st = fs.statfsSync(targetDir);
    return Math.round(((st.bavail * st.bsize) / 1024 / 1024 / 1024) * 10) / 10;
  } catch {
    return 0;
  }
}

let cachedEnv: EnvStatus | null = null;

export function detectEnvironment(forceRefresh = false): EnvStatus {
  if (cachedEnv && !forceRefresh) return cachedEnv;

  const config = loadSettings();
  const steamPath =
    config.steamPath && fs.existsSync(config.steamPath)
      ? path.normalize(config.steamPath)
      : detectSteamPath();
  const steamFound = Boolean(steamPath && fs.existsSync(steamPath));

  const cs2Path =
    config.cs2Path && fs.existsSync(config.cs2Path)
      ? path.normalize(config.cs2Path)
      : detectCs2Exe(steamPath);
  const cs2Found = Boolean(cs2Path && fs.existsSync(cs2Path));
  const cs2GameDir = cs2Found ? getCs2GameDir(cs2Path) : '';

  const avatarCacheDir = steamFound ? path.join(steamPath, 'config', 'avatarcache') : '';
  const avatarCacheFound = Boolean(avatarCacheDir && fs.existsSync(avatarCacheDir));

  const ffmpegPath =
    config.ffmpegPath && fs.existsSync(config.ffmpegPath)
      ? path.normalize(config.ffmpegPath)
      : detectFfmpeg();
  const ffmpegFound = Boolean(ffmpegPath && fs.existsSync(ffmpegPath));
  const ffmpegVersion = ffmpegFound ? getFfmpegVersion(ffmpegPath) : '';

  const hlaePath =
    config.hlaePath && fs.existsSync(config.hlaePath)
      ? path.normalize(config.hlaePath)
      : detectHlae();
  const hlaeFound = Boolean(hlaePath && fs.existsSync(hlaePath));

  const availableEncoders = ffmpegFound ? detectEncoders(ffmpegPath) : [];
  const recommendedEncoder: VideoEncoder =
    availableEncoders.includes('h264_nvenc')
      ? 'h264_nvenc'
      : availableEncoders.includes('h264_amf')
        ? 'h264_amf'
        : availableEncoders.includes('h264_qsv')
          ? 'h264_qsv'
          : 'libx264';

  const audioDevices = ffmpegFound ? detectAudioDevices(ffmpegPath) : [];
  const diskFreeGB = getDiskFreeGB(process.cwd());

  const warnings: string[] = [];
  if (!cs2Found) {
    warnings.push('未检测到 cs2.exe，请在设置中手动指定 CS2 安装路径以启用自动录像。');
  }
  if (!ffmpegFound) {
    warnings.push('未检测到 FFmpeg，请安装 FFmpeg 或在设置中指定 ffmpeg.exe 路径。');
  }
  if (audioDevices.length === 0 && ffmpegFound) {
    warnings.push('未检测到 DirectShow 音频录制设备（如 Stereo Mix），录像默认可能为无声视频。');
  }
  if (diskFreeGB > 0 && diskFreeGB < 10) {
    warnings.push(`当前磁盘可用空间仅 ${diskFreeGB} GB，整场录像建议预留 10 GB 以上。`);
  }

  cachedEnv = {
    cs2Found,
    cs2Path,
    cs2GameDir,
    steamFound,
    steamPath,
    avatarCacheDir,
    avatarCacheFound,
    ffmpegFound,
    ffmpegPath,
    ffmpegVersion,
    hlaeFound,
    hlaePath,
    availableEncoders,
    recommendedEncoder,
    audioDevices,
    diskFreeGB,
    os: `${os.platform()} ${os.release()}`,
    warnings,
    config,
  };

  return cachedEnv;
}

export function invalidateEnvCache(): void {
  cachedEnv = null;
}
