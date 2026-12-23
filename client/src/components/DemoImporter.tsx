import { useRef, useState } from 'react';
import {
  Upload,
  FileVideo,
  FolderOpen,
  Loader2,
  ArrowRight,
  History,
  Trash2,
  Gauge,
  X,
} from 'lucide-react';
import type { UploadProgressInfo } from '../api';
import type { ParsedDemo, WorkspaceDemoFile } from '../types';
import { formatBytes, formatDuration, formatMapName } from '../utils';

const SPEED_PRESETS: Array<{ value: number; label: string; hint: string }> = [
  { value: 4, label: '超稳 4 MB/s', hint: '看直播/游戏零感' },
  { value: 6, label: '均衡 6 MB/s', hint: '推荐默认（代理延迟 1~2ms）' },
  { value: 10, label: '较快 10 MB/s', hint: '闲时上传' },
  { value: 0, label: '不限速', hint: '可能占满带宽' },
];

interface DemoImporterProps {
  workspaceFiles: WorkspaceDemoFile[];
  historyDemos: ParsedDemo[];
  uploading: boolean;
  uploadInfo: UploadProgressInfo | null;
  uploadSpeedMBps: number;
  parsingLocalName: string | null;
  error: string | null;
  onUploadFile: (file: File) => void;
  onCancelUpload: () => void;
  onChangeUploadSpeed: (speedMBps: number) => void;
  onImportLocal: (fileName: string) => void;
  onSelectHistory: (demo: ParsedDemo) => void;
  onDeleteHistory: (id: string) => void;
}

export function DemoImporter({
  workspaceFiles,
  historyDemos,
  uploading,
  uploadInfo,
  uploadSpeedMBps,
  parsingLocalName,
  error,
  onUploadFile,
  onCancelUpload,
  onChangeUploadSpeed,
  onImportLocal,
  onSelectHistory,
  onDeleteHistory,
}: DemoImporterProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onUploadFile(files[0]);
  };

  const busy = uploading || Boolean(parsingLocalName);

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-6">
      {/* 拖拽上传区域 */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) handleFiles(e.dataTransfer.files);
        }}
        onClick={() => !busy && inputRef.current?.click()}
        className={`tactical-card group relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed p-10 text-center transition-all duration-200 ${
          dragging
            ? 'border-[#5B9BD5] bg-[#5B9BD5]/10 scale-[1.01]'
            : 'border-slate-700/80 hover:border-[#5B9BD5]/60'
        } ${busy ? 'cursor-wait' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".dem,.zip"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="mx-auto flex max-w-lg flex-col items-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#5B9BD5]/20 to-[#E6A832]/15 ring-1 ring-slate-600/50 transition group-hover:scale-105">
            {busy ? (
              <Loader2 className="h-8 w-8 animate-spin text-[#5B9BD5]" />
            ) : (
              <Upload className="h-8 w-8 text-[#5B9BD5]" />
            )}
          </div>

          {uploading ? (
            <>
              <h2 className="text-xl font-bold text-white">
                {uploadInfo?.phase === 'parsing'
                  ? '上传完成，正在解压并解析对局与双阵营玩家...'
                  : `正在分片上传 Demo 文件... ${uploadInfo?.percent ?? 0}%`}
              </h2>
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#5B9BD5] to-[#E6A832] transition-all duration-200"
                  style={{ width: `${Math.max(4, uploadInfo?.percent ?? 0)}%` }}
                />
              </div>
              {uploadInfo && uploadInfo.totalRawBytes > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-xs text-slate-400">
                  <span>
                    已传 {formatBytes(uploadInfo.uploadedRawBytes)} /{' '}
                    {formatBytes(uploadInfo.totalRawBytes)}
                  </span>
                  {uploadInfo.uploadedWireBytes > 0 && (
                    <span>
                      · 实际传输 {formatBytes(uploadInfo.uploadedWireBytes)}
                      {uploadInfo.compressed && uploadInfo.uploadedRawBytes > uploadInfo.uploadedWireBytes
                        ? ` (Gzip 省 ${Math.round(
                            (1 - uploadInfo.uploadedWireBytes / uploadInfo.uploadedRawBytes) * 100
                          )}%)`
                        : ''}
                    </span>
                  )}
                  {uploadInfo.phase === 'uploading' && uploadInfo.wireSpeedMBps > 0 && (
                    <span className="text-sky-300">
                      · 网络速率 {uploadInfo.wireSpeedMBps.toFixed(1)} MB/s
                    </span>
                  )}
                </div>
              )}
              {uploadInfo?.phase === 'uploading' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancelUpload();
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-200"
                >
                  <X className="h-3.5 w-3.5" />
                  取消上传
                </button>
              )}
            </>
          ) : parsingLocalName ? (
            <>
              <h2 className="text-xl font-bold text-white">正在解析 {parsingLocalName}</h2>
              <p className="mt-2 text-sm text-slate-400">
                正在读取 Source 2 事件流、识别换边前后阵营与玩家战绩...
              </p>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-extrabold tracking-tight text-white">
                拖拽或点击导入 CS2 Demo 文件
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                支持直接拖入 <span className="font-mono text-slate-200">.dem</span> 或{' '}
                <span className="font-mono text-slate-200">.zip</span> 压缩包（完美 / 5E / 官匹 / FACEIT，服务端自动解压）；默认 256 KB 小分片 + 自适应限速上传，避免占满网卡影响直播与上网
              </p>
              <div className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#5B9BD5] px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-[#5B9BD5]/20 transition group-hover:bg-[#70ace2]">
                <FileVideo className="h-4 w-4" />
                <span>选择 .dem / .zip 文件</span>
              </div>
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-5 flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-xs"
              >
                <span className="inline-flex items-center gap-1 pr-1 text-slate-400">
                  <Gauge className="h-3.5 w-3.5 text-[#5B9BD5]" />
                  上传限速:
                </span>
                {SPEED_PRESETS.map((preset) => {
                  const active = uploadSpeedMBps === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => onChangeUploadSpeed(preset.value)}
                      title={preset.hint}
                      className={`rounded-lg px-2.5 py-1 font-medium transition ${
                        active
                          ? 'bg-[#5B9BD5] text-slate-950 shadow-sm'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 本机工作区检测到的 Demo 文件 */}
      {workspaceFiles.length > 0 && (
        <section className="tactical-card rounded-2xl p-5">
          <div className="mb-3.5 flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-[#E6A832]" />
            <h3 className="text-sm font-bold text-white">本机工作区已发现 Demo</h3>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
              {workspaceFiles.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {workspaceFiles.map((wf) => {
              const isParsingThis = parsingLocalName === wf.fileName;
              return (
                <div
                  key={wf.fileName}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 transition hover:border-slate-700"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-sm font-semibold text-slate-100">
                      {wf.fileName}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {formatBytes(wf.fileSize)} · 修改于{' '}
                      {new Date(wf.modifiedAt).toLocaleString('zh-CN')}
                    </div>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => onImportLocal(wf.fileName)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E6A832]/15 px-3.5 py-2 text-xs font-semibold text-[#f3bd55] ring-1 ring-[#E6A832]/40 transition hover:bg-[#E6A832]/25 disabled:opacity-50"
                  >
                    {isParsingThis ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>解析中...</span>
                      </>
                    ) : (
                      <>
                        <span>{wf.importedDemoId ? '重新解析并打开' : '一键导入解析'}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 历史已解析 Demo */}
      {historyDemos.length > 0 && (
        <section className="tactical-card rounded-2xl p-5">
          <div className="mb-3.5 flex items-center gap-2">
            <History className="h-4 w-4 text-[#5B9BD5]" />
            <h3 className="text-sm font-bold text-white">最近解析的比赛</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {historyDemos.map((d) => (
              <div
                key={d.id}
                onClick={() => onSelectHistory(d)}
                className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 transition hover:border-[#5B9BD5]/50 hover:bg-slate-800/50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-white">
                      {formatMapName(d.mapName)}
                    </span>
                    <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold">
                      <span className="text-[#5B9BD5]">{d.scores.ct}</span>
                      <span className="mx-1 text-slate-500">:</span>
                      <span className="text-[#E6A832]">{d.scores.t}</span>
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-xs text-slate-400">
                    {d.fileName}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {d.totalRounds} 回合 · {formatDuration(d.durationSeconds)} ·{' '}
                    {d.teams.ct.length + d.teams.t.length} 名玩家
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteHistory(d.id);
                  }}
                  className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                  title="移除记录"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
