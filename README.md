# CS2 2D Replay Studio

免启动 CS2 游戏、纯网页端即时观看的 CS2 Demo 解析与 **2D 战术比赛回放器**。

导入 `.dem` 或 `.zip` 压缩包后，自动解析双阵营（CT / T）每位玩家的真实 Steam 头像、名字与整场战绩；点击 **「进入 2D 战术回放」** 或直接点击任意玩家卡片，即可在浏览器中流畅观看 60 FPS 官方雷达 2D 回放并自动聚焦该玩家视角。

![CS2 2D 战术回放主界面](docs/screenshots/03-2d-replay.png)

## 界面预览

### Demo 导入与限速上传
支持直接拖入 `.dem` 或完美/5E/官匹/FACEIT 的 `.zip` 压缩包（服务端流式解压），内置 `256 KB` 小分片 + Gzip 压缩与自适应限速（默认 `6 MB/s`），上传全程不卡直播与外网。

![Demo 导入与限速上传](docs/screenshots/01-home-import.png)

### 双阵营战绩与 Steam 头像概览
自动识别半场换边前后阵营，展示每位玩家的真实 Steam 头像、K/D/A、DMG、MVP 统计，点击任意玩家卡片即可直接聚焦进入 2D 回放。

![双阵营战绩与 Steam 头像概览](docs/screenshots/02-match-board.png)

### 2D 战术回放主界面
60 FPS 官方雷达回放，包含实时 CS2 原版武器剪影与子弹数、烟雾/燃烧弹/诱饵弹倒计时、红色 C4 倒计时、实时击杀播报、双侧队伍状态栏与双轨事件时间轴。

![2D 战术回放主界面](docs/screenshots/03-2d-replay.png)

### 玩家聚焦视角与战术画笔标注
点击玩家即可高亮其视野扇形（FOV Cone）与近 6 秒移动轨迹，支持镜头平滑跟随；开启画笔后可自由手绘战术路线（右键撤销），缩放/拖拽自动对齐地图。

![玩家聚焦视角与战术画笔标注](docs/screenshots/04-focus-and-draw.png)

### 赛后完整战绩统计表
汇总整场 `K / D / A / K/D / ADR / HS% / FK / FD / MVP / 得分` 完整数据。

![赛后完整战绩统计表](docs/screenshots/05-match-stats.png)

## 核心功能

- **零依赖游戏客户端**：纯后端 `@laihoe/demoparser2` 解析 Source 2 Demo（批量 `parseEvents` + gzip 压缩传输，解析结果本地持久化缓存），无需启动 CS2 或下载大体积录像文件。
- **`.dem` / `.zip` 直传与防卡顿上传**：支持直接上传 `.zip` 压缩包并由服务端基于 `yauzl` 流式解压（自动跳过 `__MACOSX/` 与 `._*` 干扰项）；前端采用 `256 KB` 小分片 + `.dem` 原生 Gzip 压缩 + 自适应限速（`超稳 4 MB/s` / `均衡 6 MB/s` / `较快 10 MB/s` / `不限速`），并支持取消上传自动清理临时分片。
- **双阵营玩家与真实 Steam 头像**：自动规避半场换边混淆；通过多级缓存（本地缓存 → Steam 客户端缓存 → 免 Key `miniprofile` 接口，支持自动走系统代理）获取高清头像。
- **官方高清 CS2 雷达底图与双层分屏**：内置并按需缓存 `MurkyYT/cs2-map-icons` 官方 1024×1024 雷达 PNG（支持全部竞技地图），**核子危机 / 殒命大厦 / 列车停放站** 等双层地图支持自动切换、上下层手动切换及**上下分屏同屏显示**。
- **完整 2D 战术回放体验**：
  - 60 FPS Canvas 直绘与 React HUD 解耦（侧边栏/时间轴节流 ~10 Hz + 武器 SVG 离屏预烘焙阴影位图），大幅降低浏览器 GPU/CPU 占用；
  - 102 个 CS2 官方武器/道具/刀具 SVG 图标同步显示于**两侧队伍栏**与**雷达玩家头顶**，附带实时弹药/弹匣容量、换弹指示与手持高亮；
  - 顶部回合倒计时 / 下包后 40 秒红色 C4 倒计时 + 实时击杀播报（Kill Feed）+ 下包（3.125s）/ 拆包（5s/10s）进度条与雷达弧环；
  - 底部回合选择条（胜负原因图标、半场分隔与经济局标签）+ 双轨事件时间轴（C4 红条、击杀簇、按队伍颜色下划线标记的烟/火/闪/雷/诱饵弹，支持悬浮预览与点击跳转）；
  - 道具飞行轨迹（自动处理长局跨回合 `entityid` 复用）、烟雾弹云团倒计时环、燃烧弹光晕、**诱饵弹声波脉冲**、闪光/高爆扩散波纹与开火弹道射线；
  - **单玩家聚焦模式**：高亮视野扇形（FOV Cone）与近 6 秒移动轨迹，支持镜头平滑跟随；
  - **阵营战争迷雾**：可切换「双方视角 / 仅看 CT / 仅看 T」；
  - **战术画笔标注**：按 `H` 开启自由手绘（右键撤销上一笔），缩放/拖拽自动对齐地图；
  - **赛后完整数据统计弹窗（战绩表）**：`K / D / A / K/D / ADR / HS% / FK / FD / MVP / 得分`。

## 快捷键

| 按键 | 功能 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `Q` / `W` / `E` | 减速 / 恢复 1x / 加速（0.25x – 8x） |
| `A` / `D` | 快退 / 快进 5 秒 |
| `Z` / `X` / `C` | 上一回合 / 重播本回合 / 下一回合 |
| `H` | 开启 / 关闭战术画笔（右键撤销） |
| `Esc` | 关闭弹窗或取消聚焦玩家 |
| 滚轮 / 拖拽 / 双击 | 缩放 / 平移 / 复位雷达视角 |

## 快速启动（本地开发）

```bash
npm run dev
```

启动后访问：`http://localhost:5173`（后端运行在 `http://127.0.0.1:3001`）。

## Docker 部署

1. 复制环境变量模板并按需修改：
   ```bash
   cp .env.example .env
   ```
   如需在容器内拉取 Steam 头像或 GitHub 雷达底图，请在 `.env` 中配置 `HTTP_PROXY` / `HTTPS_PROXY`。
2. 启动服务：
   ```bash
   docker compose up -d --build
   ```
   启动后访问：`http://<服务器IP>:3001`，所有上传的 Demo、解析缓存、头像与雷达底图均持久化在 `./data` 目录中。

## GitHub Actions CI/CD

工作流文件位于 [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml)：
- **`build-and-push` (`ubuntu-latest`)**：推送 `main` 或发起 PR 时自动进行前后端 TypeScript 构建校验；合并到 `main` 后构建 Docker 镜像并推送至 `ghcr.io/potatoii/cs2-2d-replay-studio:latest`。
- **`deploy` (`self-hosted` Runner)**：在目标服务器（`/opt/cs2-replay-studio`）自动拉取最新镜像、重建容器、执行 `/api/health` 健康检查并清理旧镜像。

## 备注

- 后端同时保留了此前实现的本机 CS2 + FFmpeg 3D 录制 API（`/api/exports`），后续如需部署独立 GPU 渲染节点可随时扩展接入。
