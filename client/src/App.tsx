import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteDemo,
  fetchDemoReplay,
  fetchDemos,
  fetchEnv,
  fetchWorkspaceDemos,
  importLocalDemo,
  updateEnvConfig,
  uploadDemo,
  type UploadProgressInfo,
} from './api';
import { DemoImporter } from './components/DemoImporter';
import { Header } from './components/Header';
import { MatchBoard } from './components/MatchBoard';
import { SettingsModal } from './components/SettingsModal';
import { ReplayViewer } from './components/replay/ReplayViewer';
import type {
  EnvConfig,
  EnvStatus,
  ParsedDemo,
  PlayerSummary,
  ReplayData,
  WorkspaceDemoFile,
} from './types';

export default function App() {
  const [env, setEnv] = useState<EnvStatus | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceDemoFile[]>([]);
  const [historyDemos, setHistoryDemos] = useState<ParsedDemo[]>([]);
  const [currentDemo, setCurrentDemo] = useState<ParsedDemo | null>(null);

  const [replayData, setReplayData] = useState<ReplayData | null>(null);
  const [replayFocusSteamId, setReplayFocusSteamId] = useState<string | null>(null);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [loadingPlayerName, setLoadingPlayerName] = useState<string | null>(null);
  const [showReplay, setShowReplay] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadInfo, setUploadInfo] = useState<UploadProgressInfo | null>(null);
  const [uploadSpeedMBps, setUploadSpeedMBps] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('cs2_upload_speed_mbps'));
      if ([0, 10, 20, 50].includes(saved) && window.localStorage.getItem('cs2_upload_speed_mbps') !== null) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 20;
  });
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [parsingLocalName, setParsingLocalName] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const loadInitialData = useCallback(async () => {
    const [envRes, wfRes, demoRes] = await Promise.allSettled([
      fetchEnv(),
      fetchWorkspaceDemos(),
      fetchDemos(),
    ]);
    if (envRes.status === 'fulfilled') setEnv(envRes.value);
    if (wfRes.status === 'fulfilled') setWorkspaceFiles(wfRes.value);
    if (demoRes.status === 'fulfilled') setHistoryDemos(demoRes.value);
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const handleChangeUploadSpeed = (speed: number) => {
    setUploadSpeedMBps(speed);
    try {
      window.localStorage.setItem('cs2_upload_speed_mbps', String(speed));
    } catch {
      // ignore
    }
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleUploadFile = async (file: File) => {
    setImportError(null);
    setUploading(true);
    setUploadInfo({
      percent: 0,
      phase: 'uploading',
      wireSpeedMBps: 0,
      effectiveSpeedMBps: 0,
      uploadedRawBytes: 0,
      totalRawBytes: file.size,
      uploadedWireBytes: 0,
      compressed: false,
    });
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    try {
      const demo = await uploadDemo(file, (info) => setUploadInfo(info), {
        maxWireMBps: uploadSpeedMBps,
        signal: controller.signal,
      });
      setCurrentDemo(demo);
      setReplayData(null);
      setHistoryDemos((prev) => [demo, ...prev.filter((d) => d.id !== demo.id)]);
      showToast('ok', `已解析 ${demo.fileName}（${demo.teams.ct.length + demo.teams.t.length} 名玩家）`);
    } catch (err) {
      if (controller.signal.aborted) {
        showToast('ok', '已取消上传');
      } else {
        setImportError(err instanceof Error ? err.message : '上传解析失败');
      }
    } finally {
      uploadAbortRef.current = null;
      setUploading(false);
      setUploadInfo(null);
    }
  };

  const handleImportLocal = async (fileName: string) => {
    setImportError(null);
    setParsingLocalName(fileName);
    try {
      const demo = await importLocalDemo(fileName);
      setCurrentDemo(demo);
      setReplayData(null);
      setHistoryDemos((prev) => [demo, ...prev.filter((d) => d.id !== demo.id)]);
      const wf = await fetchWorkspaceDemos();
      setWorkspaceFiles(wf);
      showToast('ok', `已成功解析本地 Demo: ${fileName}`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '解析本地 Demo 失败');
    } finally {
      setParsingLocalName(null);
    }
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await deleteDemo(id);
      setHistoryDemos((prev) => prev.filter((d) => d.id !== id));
      if (currentDemo?.id === id) {
        setCurrentDemo(null);
        setReplayData(null);
        setShowReplay(false);
      }
      const wf = await fetchWorkspaceDemos();
      setWorkspaceFiles(wf);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '删除失败');
    }
  };

  const openReplay = async (focusPlayer?: PlayerSummary) => {
    if (!currentDemo) return;
    setReplayFocusSteamId(focusPlayer?.steamid || null);

    // 如果已经加载过同一个 demo 的回放数据，直接秒开
    if (replayData && replayData.demoId === currentDemo.id) {
      setShowReplay(true);
      return;
    }

    setLoadingReplay(true);
    setLoadingPlayerName(focusPlayer?.name || null);
    try {
      const data = await fetchDemoReplay(currentDemo.id);
      setReplayData(data);
      setShowReplay(true);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '加载 2D 回放数据失败');
    } finally {
      setLoadingReplay(false);
      setLoadingPlayerName(null);
    }
  };

  const handleSaveEnv = async (config: Partial<EnvConfig>) => {
    const updated = await updateEnvConfig(config);
    setEnv(updated);
    showToast('ok', '设置已保存');
  };

  return (
    <div className="min-h-screen pb-12">
      <Header onOpenSettings={() => setSettingsOpen(true)} />

      <main className="mx-auto max-w-7xl px-5 py-6">
        {currentDemo ? (
          <MatchBoard
            demo={currentDemo}
            loadingReplay={loadingReplay}
            loadingPlayerName={loadingPlayerName}
            onBackToImport={() => {
              setCurrentDemo(null);
              setShowReplay(false);
            }}
            onOpenFullReplay={() => void openReplay()}
            onSelectPlayer={(player) => void openReplay(player)}
          />
        ) : (
          <DemoImporter
            workspaceFiles={workspaceFiles}
            historyDemos={historyDemos}
            uploading={uploading}
            uploadInfo={uploadInfo}
            uploadSpeedMBps={uploadSpeedMBps}
            parsingLocalName={parsingLocalName}
            error={importError}
            onUploadFile={handleUploadFile}
            onCancelUpload={handleCancelUpload}
            onChangeUploadSpeed={handleChangeUploadSpeed}
            onImportLocal={handleImportLocal}
            onSelectHistory={(d) => {
              setCurrentDemo(d);
              setReplayData(null);
            }}
            onDeleteHistory={handleDeleteHistory}
          />
        )}
      </main>

      {showReplay && replayData && (
        <ReplayViewer
          replay={replayData}
          initialFocusSteamId={replayFocusSteamId}
          onBack={() => setShowReplay(false)}
        />
      )}

      {settingsOpen && env && (
        <SettingsModal
          env={env}
          onClose={() => setSettingsOpen(false)}
          onSaveEnv={handleSaveEnv}
          onNotify={showToast}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium shadow-2xl ring-1 backdrop-blur-md transition ${
            toast.type === 'ok'
              ? 'bg-emerald-950/90 text-emerald-200 ring-emerald-500/40'
              : 'bg-rose-950/90 text-rose-200 ring-rose-500/40'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
