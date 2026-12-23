import { Settings, Crosshair, Radio } from 'lucide-react';

interface HeaderProps {
  onOpenSettings: () => void;
}

export function Header({ onOpenSettings }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0b0e14]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B9BD5]/30 to-[#E6A832]/30 ring-1 ring-slate-600/50">
            <Crosshair className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-extrabold tracking-tight text-white">
                CS2 2D Replay Studio
              </h1>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-500/30">
                免游戏
              </span>
            </div>
            <p className="text-xs text-slate-400">
              导入 Demo · 解析双阵营玩家头像与战绩 · 网页端即时观看 2D 战术回放
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-1.5 rounded-lg bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 ring-1 ring-sky-500/25 sm:flex">
            <Radio className="h-3.5 w-3.5" />
            <span>纯网页 2D 引擎</span>
          </div>

          <button
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-lg bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700/70 transition hover:bg-slate-700/80"
            title="设置"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">设置</span>
          </button>
        </div>
      </div>
    </header>
  );
}
