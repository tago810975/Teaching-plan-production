# 交接摘要：外置题库 DLC 接入与体验优化

> 生成时间：2026-12-15  
> 主仓库基线：`d:\Teaching-plan-production\Teaching-plan-production`（基于 commit `9082c64`，当前工作区改动**尚未提交**）  
> 题库仓库：`D:\教学案库\试卷题库\shanghai-physics-kb`（最新 commit `e4341ed`，工作区干净）

---

## 1. 需求背景

将独立维护的本地题库项目 `shanghai-physics-kb` 以类似「外置 DLC」的方式接入教学案生产软件：

1. **首页独立入口**：软件首页左侧栏新增「题库」入口，并以软件原生页面（类似文档分组网格）展示试卷目录，支持按**年级（高一 / 高二 / 高三）、分类、学校试卷阶段、学年、学期、区县、关键词**筛选，不直接内嵌题库网页。
2. **直连编辑与索引同步**：点击题库中的试卷卡片，直接在教学案编辑器中打开并修改原 `.tplan` 母版；保存时自动通知题库服务刷新该试卷索引，下次切回题库无需手动重新加载。
3. **工作区严格隔离**：题库目录（`kbDir`）下的 `.tplan` 文件不进入首页「最近修改」，在工作区目录扫描中也被排除。
4. **后续团队扩展**：当前单人本机使用，后续计划扩展给其他老师共用。

---

## 2. 已敲定的设计决策

详细架构决策见 [docs/decisions-kb-dlc.md](docs/decisions-kb-dlc.md)，核心约定如下：

1. **本地 DLC 挂载与进程管理**：
   - 在软件设置中配置外置题库目录 `kbDir`，主进程通过 Electron `utilityProcess` 按需拉起题库服务，不依赖用户本机全局 Node/npm 环境。
2. **严格数据隔离**：
   - `recent.json` 与工作区文件扫描（`scanDir`）显式过滤 `kbDir` 下的 `.tplan` 路径，防止题库试卷污染日常教学案工作区。
3. **原生题库目录界面**：
   - 使用原生 React 组件 `KbView.tsx` 对接题库 `/api/overview` 与本地 `.tplan` 打开路径，复用软件现有主题（默认 / 赤黑 / 月潮）。
4. **首页 Keep-Alive 与概览缓存**：
   - `HomeScreen` 改为常驻挂载（通过 `.home.is-inactive` 隐藏），从文档编辑页切回首页时保留原有视图（`recent` / `kb` / `folder` / `group`）、筛选条件和滚动位置。
   - 主进程 `kb-dlc.ts` 缓存 `KbOverview`，仅在保存题库试卷（`refreshKbPaper`）、手动点击同步或进程重启时失效缓存；`getKbStatus()` 在目录校验通过后不再返回陈旧 `lastError`。
5. **学校试卷阶段分类对齐后端**：
   - 阶段枚举与顺序严格对齐题库后端 `paper-classification.ts`：`开学考`、`第一次月考`、`期中考试`、`第二次月考`、`期末考试`、`其他（待核对）`。
6. **UI 统一调整**：
   - 首页左侧大纲栏默认加宽至 `284px` 并支持悬浮长按拖拽调宽（`.home-splitter`）。
   - 标题栏题库标签页左侧图标显示「题」，`题库` 徽章使用 `currentColor` 自适应对比度。
   - 题库页面顶部筛选控件与学年/学期/区县下拉框统一左对齐，控件高度统一至 `min-height: 36px`、`14px` 字号。

---

## 3. 已完成的代码改动（主仓库未提交）

### 新增文件（5 个）
- `docs/decisions-kb-dlc.md` — 外置题库 DLC 接入设计决策记录
- `src/main/kb-dlc.ts` — DLC 目录校验、`utilityProcess` 生命周期、`KbOverview` 缓存与 `/api/refresh` 触发
- `src/main/ipc/kb.ts` — 题库状态、目录选择、概览与试卷路径解析 IPC 处理器
- `src/renderer/src/home/KbView.tsx` — 原生题库浏览与多维筛选视图
- `test/main/kb-dlc.test.ts` — `kb-dlc` 主进程单元测试

### 修改文件（18 个）
- **主进程 / 共享契约 / Preload**：
  - `src/shared/ipc.ts`、`src/preload/index.ts`、`src/main/ipc/register.ts`、`src/main/index.ts`
  - `src/main/settings.ts`、`src/main/storage/settings-store.ts`（持久化 `kbDir`）
  - `src/main/library.ts`、`src/main/ipc/project.ts`（`recent.json` 与 `scanDir` 隔离 `kbDir`）
  - `test/main/__snapshots__/ipc-contract.test.ts.snap`
- **渲染进程 / 状态 / 样式**：
  - `src/renderer/src/App.tsx`（`HomeScreen` 保活、`kbSaveNonce` 联动）
  - `src/renderer/src/TabBar.tsx`（题库标签页「题」图标与「题库」徽章）
  - `src/renderer/src/TabTransition.tsx`（截图选择器排除 `.home.is-inactive`）
  - `src/renderer/src/home/HomeScreen.tsx`（`active` 保活控制、拖拽调宽侧栏、题库视图挂载）
  - `src/renderer/src/home/HomeSidebar.tsx`（题库入口）
  - `src/renderer/src/home/SettingsDialog.tsx`（外置题库目录设置项）
  - `src/renderer/src/state/useWorkspaceFiles.ts`、`src/renderer/src/state/workspace.ts`（题库试卷标记 `isKbPaper` 与保存后刷新通知）
  - `src/renderer/src/styles/app.css`（题库界面样式、左对齐筛选控件、标签页徽章、`.home.is-inactive` 与侧栏分隔条）

### 已通过的验证
最近一次代码修改后在 `d:\Teaching-plan-production\Teaching-plan-production` 执行结果：
- `npm.cmd run typecheck`：通过（退出码 0）
- `npm.cmd test`：89 个测试文件全部通过（891 passed | 2 skipped）
- `npm.cmd run build`：`electron-vite build` 构建成功

---

## 4. 未解决问题与注意事项

1. **主仓库改动尚未提交**：以上 23 个新增/修改文件均停留在本地工作区，尚未 `git commit` / 推送远程。
2. **三套主题下的实机目视验收**：本轮调整了题库顶部左对齐筛选栏、下拉框激活态及标题栏「题库」徽章，需在**赤黑（noir）、月潮（tide）、默认主题**下做一次实机启动验收，确认无遮挡、截断或对比度问题。
3. **发版与分发准备**：若后续打包新版本（如 `0.8.0`），需同步补充用户文档中的外置题库配置说明，并确保 `shanghai-physics-kb` 的构建产物（`dist/server.mjs` + `dist/web/`）与配置路径一致。

---

## 5. 下一步待办

1. **实机回归验收**：启动软件验证三套主题下的题库筛选项（含高一/二/三、第一次月考/期中/第二次月考）、编辑保存后自动刷新索引、切回首页状态保留、以及「最近修改」工作区隔离。
2. **提交代码到远程仓库**：整理提交信息并提交主仓库改动（可决定是否保留或提交本 `HANDOFF.md`）。
3. **后续扩展（按需）**：多教师共用题库时的目录同步/只读保护机制规划，以及下一版本打包发布。
