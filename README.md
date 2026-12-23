# CS2 2D Replay Studio

免启动 CS2 游戏、纯网页端即时观看的 CS2 Demo 解析与 **2D 战术比赛回放器**。

导入 `.dem` 文件后，自动解析双阵营（CT / T）每位玩家的真实 Steam 头像、名字与整场战绩；点击 **「进入 2D 战术回放」** 或直接点击任意玩家卡片，即可在浏览器中流畅观看 60 FPS 官方雷达 2D 回放并自动聚焦该玩家视角。

## 核心功能

- **零依赖游戏客户端**：纯后端 `@laihoe/demoparser2` 解析 Source 2 Demo（16 回合比赛约 3 秒提取完成并本地缓存），无需启动 CS2 或下载大体积录像文件。
- **双阵营玩家与真实 Steam 头像**：自动规避半场换边混淆；通过多级缓存（本地缓存 → Steam 客户端缓存 → 免 Key `miniprofile` 接口，支持自动走 Windows 系统代理）获取高清头像。
- **官方高清 CS2 雷达底图**：自动按需下载并缓存 `MurkyYT/cs2-map-icons` 官方 1024×1024 雷达 PNG（支持 Dust II、Mirage、Inferno、Nuke、Overpass、Ancient、Anubis、Vertigo、Train 等全部地图及双层地图楼层切换）。
- **完整 2D 战术回放体验**：
  - 60 FPS 线性与最短角弧插值移动（8 Hz 采样平滑插值）；
  - 双侧实时队伍状态栏（Steam 头像、血条、金钱、护甲/头盔、拆弹器/C4、主副武器与烟闪雷火道具计数）；
  - 顶部回合倒计时 / 下包后 40 秒红色 C4 倒计时 + 实时击杀播报（Kill Feed）；
  - 底部回合选择条（含胜负原因图标、半场分隔与经济局标签）+ 双轨事件时间轴（C4 红条、击杀簇、道具点，支持悬浮预览与点击跳转）；
  - 道具飞行轨迹、烟雾弹云团倒计时环、燃烧弹光晕、闪光/高爆扩散波纹、开火弹道射线与 C4 携带/掉落/下包/爆炸状态；
  - **单玩家聚焦模式**：点击玩家卡片或雷达图标即可高亮其视野扇形（FOV Cone）与近 6 秒移动轨迹，支持镜头平滑跟随；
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
