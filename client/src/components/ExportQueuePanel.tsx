import { useState } from 'react';
import {
  Film,
  Play,
  Download,
  FolderOpen,
  Trash2,
  Square,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Crosshair,
} from 'lucide-react';
import type { ExportJob } from '../types';
import {
  formatBytes,
  formatDuration,
  formatMapName,
  isJobActive,
  jobStatusLabel,
} from '../utils';

interface ExportQueuePanelProps {
  jobs: ExportJob[];
  onStopJob: (id: string, savePartial: boolean) => void;
  onDeleteJob: (id: string) => void;
  onOpenFolder: (id: string) => void;
}

export function ExportQueuePanel({
  jobs,
  onStopJob,
  onDeleteJob,
  onOpenFolder,
}: ExportQueuePanelProps) {
  const [previewJob, setPreviewJob] = useState<ExportJob | null>(null);

  return (
    <section id="exports-section" className="tactical-card rounded-2xl p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Film className="h-5 w-5 text-[#5B9BD5]" />
          <h2 className="text-base font-bold text-white">第一视角录像任务与成片库</h2>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
            {jobs.length}
          </span>
        </div>
      </div>

      {jobs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 py-10 text-center text-sm text-slate-500">
          暂无录像任务。导入 Demo 并点击任意玩家即可开始导出第一视角整场录像。
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => {
            const active = isJobActive(job.status);
            const completed = job.status === 'completed';
            const failed = job.status === 'failed';

            return (
              <div
                key={job.id}
                className="rounded-xl border border-slate-800/90 bg-slate-900/65 p-4 transition hover:border-slate-700"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <img
                      src={job.playerAvatarUrl}
                      alt={job.playerName}
                      className={`h-11 w-11 shrink-0 rounded-lg object-cover ring-2 ${
                        job.playerSide === 'ct' ? 'ring-[#5B9BD5]/40' : 'ring-[#E6A832]/40'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-white">
                          {job.playerName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            active
                              ? 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30'
                              : completed
                                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                                : failed
                                  ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                                  : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {active && <Loader2 className="h-3 w-3 animate-spin" />}
                          {completed && <CheckCircle2 className="h-3 w-3" />}
                          {failed && <AlertCircle className="h-3 w-3" />}
                          {jobStatusLabel(job.status)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-400">
                        <span>{formatMapName(job.mapName)}</span>
                        <span>
                          {job.mode === 'full'
                            ? '整场录像'
                            : `R${job.startRound}–R${job.endRound}`}
                        </span>
                        <span>
                          {job.width}×{job.height}@{job.fps}fps
                        </span>
                        <span>{job.encoder}</span>
                        {job.outputFileSize > 0 && (
                          <span className="text-slate-200">
                            {formatBytes(job.outputFileSize)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 操作按钮 */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {active && (
                      <button
                        onClick={() => onStopJob(job.id, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-500/40 transition hover:bg-amber-500/30"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        停止并保存
                      </button>
                    )}

                    {completed && (
                      <>
                        <button
                          onClick={() => setPreviewJob(job)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#5B9BD5] px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-[#70ace2]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          在线预览
                        </button>
                        <a
                          href={`/api/exports/${job.id}/download`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 ring-1 ring-slate-700 transition hover:bg-slate-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下载 MP4
                        </a>
                        <button
                          onClick={() => onOpenFolder(job.id)}
                          className="rounded-lg bg-slate-800 p-1.5 text-slate-300 ring-1 ring-slate-700 transition hover:bg-slate-700 hover:text-white"
                          title="在文件夹中显示"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}

                    {!active && (
                      <button
                        onClick={() => onDeleteJob(job.id)}
                        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                        title="删除记录与视频"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 进度与 GSI 实时状态 */}
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">{job.statusMessage}</span>
                    <span className="font-mono text-slate-400">
                      {active ? `${formatDuration(job.recordedSeconds)} · ` : ''}
                      {job.progress}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        completed
                          ? 'bg-emerald-500'
                          : failed
                            ? 'bg-amber-500'
                            : 'bg-gradient-to-r from-[#5B9BD5] to-[#E6A832]'
                      }`}
                      style={{ width: `${Math.max(2, job.progress)}%` }}
                    />
                  </div>
                  {active && job.gsi && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-950/70 px-3 py-1.5 font-mono text-[11px] text-slate-400">
                      <span>
                        回合 <strong className="text-white">{job.gsi.currentRound}</strong>
                      </span>
                      <span>
                        比分 <strong className="text-[#5B9BD5]">{job.gsi.scoreCt}</strong>:
                        <strong className="text-[#E6A832]">{job.gsi.scoreT}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Crosshair className="h-3 w-3 text-[#5B9BD5]" />
                        观战:{' '}
                        <strong
                          className={
                            job.gsi.lockedOnTarget ? 'text-emerald-400' : 'text-amber-300'
                          }
                        >
                          {job.gsi.spectatingName || '等待切换'}
                          {job.gsi.lockedOnTarget ? ' (已锁定)' : ''}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 内置视频预览弹窗 */}
      {previewJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="tactical-card w-full max-w-4xl overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {previewJob.playerName} · {formatMapName(previewJob.mapName)}
                </h3>
                <p className="font-mono text-xs text-slate-400">
                  {previewJob.outputFileName}
                </p>
              </div>
              <button
                onClick={() => setPreviewJob(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-black">
              <video
                src={`/api/exports/${previewJob.id}/video`}
                controls
                autoPlay
                className="max-h-[70vh] w-full"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
