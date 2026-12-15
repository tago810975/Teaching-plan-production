# 外置题库 DLC 接入决策与规划（`shanghai-physics-kb`）

> 状态：已确认（2026-12-15）。按本规划分两仓实施，方便检查与后续接手。

## 1. 需求与硬约束

1. **外置 DLC 形态**：`D:\教学案库\试卷题库\shanghai-physics-kb` 保持独立仓库，继续独立完成 `.docx`/PDF 入库、AI 打标、MCP 组卷与 GitHub 同步；主软件安装包不包含题库数据，通过设置中的 `kbDir` 挂载目录即可启用。
2. **首页独立入口**：软件首页左侧栏提供独立的「题库」入口，可直接浏览试卷目录、按章节/题型/难度/区县/年份筛选题目、预览整卷与选题篮。
3. **工作区与最近记录严格隔离**：
   - `listProjects()` 扫描教学案库时显式跳过 `kbDir`（即使 `kbDir` 位于教学案库目录之内）。
   - 从题库打开或保存 `kbDir` 内的母版 `.tplan` 时，**不写入 `recent.json`**、**不调用 `app.addRecentDocument`**，首页「最近修改」列表不会出现题库试卷。
   - 编辑区标签页带「题库」角标提示当前正在编辑题库母版。
4. **题库试题直接编辑与索引联动**：
   - 在题库预览/试题详情点击「编辑试题 / 编辑原卷」→ 主软件直接打开 `papers/<paper_id>.tplan` 并定位到对应 `blockId`。
   - `Ctrl+S` 原子写回母版后保留原有 `block.id`（`tags/<paper_id>.tags.json` 与 `manual_verified: true` 无损保留），并自动触发单卷增量刷新 `POST /api/refresh { paperId }`，题库工作台实时失效查询并同步最新内容。
5. **后续分发给其他老师（零环境依赖）**：
   - 题库仓库预打包为无外部依赖的单文件 `dist/server.mjs` + 静态前端 `dist/web/`。
   - 主软件使用 Electron 内置 Node 24（`utilityProcess.fork`，自带 `node:sqlite`）托管运行，其他老师电脑**无需安装 Node.js 或执行 `npm install`**。

## 2. 技术选型结论：方案 A（预打包外置 DLC + `utilityProcess` 托管）

| 维度 | 方案 A（已选） | 方案 B（主软件原生重写 UI） |
|---|---|---|
| 首期落地速度 | **快**：直接复用 `shanghai-physics-kb` 现有 React 19 + Fastify + `node:sqlite` 工作台 | 慢：需移植 6 个页面及目录/检索/审核交互 |
| 独立仓库演进 | **解耦**：题库更新筛选或分类逻辑只需更新题库仓库 | 半耦合：UI 变更需两边同步发版 |
| 他人免环境使用 | **支持**：Electron 内置 Node 运行 `dist/server.mjs` | 支持 |
| 主题风格统一 | 暂不统一（工作台独立清爽样式，符合当前阶段目标） | 原生适配 7 套主题 |

> **演进路径**：本轮在主软件侧落地的 `kbDir` 挂载、`scanDir`/`recent.json` 隔离、`blockId` 定位打开与保存回刷机制均为通用基础设施；日后若需要将题库 UI 彻底原生化（方案 B），这些基础能力可 100% 复用。

## 3. 题库 DLC 目录与通信契约

### 3.1 有效 DLC 目录要求
主进程 `validateKbDir(dir)` 校验以下 4 项存在且可读：
- `papers/`（目录，存放 `<paper_id>.tplan` 与 `.meta.json`）
- `data/taxonomy.json`
- `dist/server.mjs`（由题库仓库 `npm run build:dlc` 生成的单文件 ESM 服务入口）
- `dist/web/index.html`（静态工作台页面）

### 3.2 主进程 ↔ 题库子进程（`utilityProcess`）
- 环境变量：`KB_ROOT_DIR = <kbDir>`，`KB_EMBED = '1'`。
- 启动后监听 `127.0.0.1:0`（随机空闲端口），通过 `process.parentPort` 上报：
  - `{ type: 'ready', url, port }`
  - `{ type: 'error', message }`
- 退出时主进程向子进程发送 `{ type: 'shutdown' }`，应用 `before-quit` 兜底终止子进程。
- 主软件渲染进程不直接嵌入题库网页（无 `<iframe>`），而是由主进程通过 `kb:get-overview` 拉取 `/api/overview` 索引数据，在首页以与「文档分组」一致的原生卡片界面渲染；独立运行 `shanghai-physics-kb` Web 端时仍保持 `frame-ancestors 'none'`。

### 3.3 题库浏览器与原生编辑器联动
- 题库页面按**年级（高一 / 高二 / 高三）**、**试卷分类（学校试卷 + 期中/期末/月考/单元测、高考真题、一模、二模、市调研、联考）**、**学年 / 学期 / 区县 / 关键词**筛选试卷卡片。
- 点击任意试卷卡片 → 主进程通过 `kb:paper-path` 解析 `papers/<paperId>.tplan`，直接在新标签页打开，支持在教学案编辑器中修改题目内容、公式与插图。
- 保存母版后主进程自动调用 `POST /api/refresh { paperId }` 单卷增量更新索引，渲染进程递增 `saveNonce` 自动刷新题库目录。

## 4. 两仓改动清单

### 4.1 `shanghai-physics-kb`
1. `src/server/app.ts`：`dist/web` 路径改为基于 `cfg.rootDir`；支持 `KB_EMBED=1` 的 `frame-ancestors`；`POST /api/refresh` 支持可选 `{ paperId }` 单卷重建；`POST /api/export` 返回 `filePath`。
2. `src/server/dlc-entry.ts`：Electron `utilityProcess` 入口，随机端口启动 Fastify 并通过 `parentPort` 回传 `ready`/`error` 及处理 `shutdown`。
3. `scripts/build-dlc.mjs` & `package.json`：`build:dlc` 脚本调用 `esbuild` 打包 `dist/server.mjs`。
4. `web/host-bridge.ts` & `web/{Exam,Questions,Dialogs,main}.tsx`：嵌入态显示「编辑原卷 / 编辑试题 / 在软件中打开」按钮并监听 `paper-updated` 刷新查询。

### 4.2 `Teaching-plan-production`
1. `src/shared/ipc.ts` & `src/preload/index.ts`：新增 `KbStatus`、6 个 `kb:*` 通道及 `OpenedProject.isKbPaper`。
2. `src/main/settings.ts` & `src/main/storage/settings-store.ts`：新增 `kbDir` 持久化读写。
3. `src/main/kb-dlc.ts` & `src/main/ipc/kb.ts`：DLC 目录校验、子进程托管与单卷增量刷新。
4. `src/main/library.ts` & `src/main/ipc/project.ts`：`scanDir` / `listProjects` / `openAt` / `saveProject` 严格隔离 `kbDir`，保存母版后自动刷新索引。
5. `src/renderer/`：`SettingsDialog`（挂载/清除题库目录）、`HomeSidebar`（「题库」入口）、`KbView`（内嵌 `<iframe>` 与桥接）、`workspace` / `useWorkspaceFiles` / `App` / `TabBar`（支持 `focusBlockId` 定位与「题库」标签角标）。

## 5. 验收检查项
- [ ] `shanghai-physics-kb`：`npm run build:dlc`、`npm run typecheck`、`npm test` 全部通过，`dist/server.mjs` 与 `dist/web/index.html` 生成完整。
- [ ] `Teaching-plan-production`：`npm run typecheck`、`npm test`、`npm run build` 全部通过。
- [ ] 隔离校验：配置 `kbDir` 后（含 `kbDir` 位于 `libraryDir` 内的场景），`listProjects()` 与 `recent.json` 均不包含题库试卷。
- [ ] 编辑闭环：题库内点击「编辑试题 / 编辑原卷」直接定位到 `blockId`；保存后触发单卷索引更新，工作台内容同步刷新。
