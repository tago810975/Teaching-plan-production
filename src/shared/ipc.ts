/**
 * 主进程与渲染进程之间的通信契约。
 *
 * 渲染进程不直接接触文件系统，所有磁盘操作经由这里定义的接口交给主进程。
 */
import type { ExportFormat } from './export-name'
import type { DocGroup, HomeOrganization, PinnedFolder } from './home-groups'
export type { DocGroup, HomeOrganization, PinnedFolder }
import type { ShortcutActionId, ShortcutMap } from './shortcuts'
export type { ShortcutActionId, ShortcutMap }
import type { ThemeEffectsOff, ThemeId } from './themes'
import type { Asset, Block, Project, ProjectBundle, RichText, Variant } from '@core/model/types'
import type { CompileBookOptions } from '@core/model/compile-book'
export type { CompileBookOptions }
import type { SearchMatchStatus } from '@core/import/zujuan-search'
export type { SearchMatchStatus }
import type { OptionStopScheme } from '@core/model/option-stop-schemes'
import type { ProjectSummary } from '@core/project-file/codec'
import type { TemplateDefaults } from '@core/template/defaults'
import type { FormatPreset, PresetLayoutDefaults } from '@core/presets'

/** 墨案采集窗口的预加载脚本向主进程报告页面内记录到的请求（{ request } 或 { note }） */
export const MOAN_CAPTURE_CHANNEL = 'moan-capture:report'
/** 墨案窗口内悬浮导入工具栏向主进程发送操作（'import-current' | 'import-folder'） */
export const MOAN_ACTION_CHANNEL = 'moan-capture:action'
/** 主进程向墨案窗口悬浮导入工具栏同步状态（{ busy, status, hasPlan, folderName }） */
export const MOAN_STATE_CHANNEL = 'moan-capture:state'

export const IPC = {
  openProject: 'project:open',
  openProjectAt: 'project:open-at',
  saveProject: 'project:save',
  getStartupFile: 'app:get-startup-file',
  getAppInfo: 'app:get-info',
  /** 打开墨案窗口（从墨案导入） */
  openMoanImport: 'moan:open-import',
  getTemplateDefaults: 'template:get-defaults',
  listProjects: 'library:list',
  chooseLibraryDir: 'library:choose-dir',
  chooseFolder: 'dialog:choose-folder',
  getHomeOrganization: 'home:get-organization',
  setHomeOrganization: 'home:set-organization',
  listGroupFiles: 'home:list-group-files',
  pickImages: 'dialog:pick-images',
  createProject: 'project:create',
  compileBook: 'project:compile-book',
  saveExtractedProject: 'project:save-extracted',
  removeRecent: 'library:remove-recent',
  revealInFolder: 'shell:reveal',
  importDocx: 'import:docx',
  createFromDocx: 'project:create-from-docx',
  getDefaultPreset: 'settings:get-default-preset',
  getOptionStopSchemes: 'settings:get-option-stop-schemes',
  getLocalPlaces: 'files:local-places',
  listFolder: 'files:list-folder',
  listSubfolders: 'files:list-subfolders',
  renameFile: 'files:rename',
  trashFile: 'files:trash',
  readProject: 'project:read',
  createFromDocxAt: 'project:create-from-docx-at',
  setOptionStopSchemes: 'settings:set-option-stop-schemes',
  setDefaultPreset: 'settings:set-default-preset',
  getDocxCreateDirMode: 'settings:get-docx-create-dir-mode',
  setDocxCreateDirMode: 'settings:set-docx-create-dir-mode',
  exportCheck: 'export:check',
  getExportPointsDefault: 'settings:get-export-points-default',
  getMathUpright: 'settings:get-math-upright',
  workbuddyStatus: 'workbuddy:status',
  workbuddyConnect: 'workbuddy:connect',
  workbuddyDisconnect: 'workbuddy:disconnect',
  workbuddyStart: 'workbuddy:start',
  workbuddyUpdate: 'workbuddy:update',
  workbuddyCancel: 'workbuddy:cancel',
  workbuddyResult: 'workbuddy:result',
  workbuddyRedrawStart: 'workbuddy:redraw-start',
  workbuddyRedrawCancel: 'workbuddy:redraw-cancel',
  workbuddyRedrawResult: 'workbuddy:redraw-result',
  workbuddySearchStart: 'workbuddy:search-start',
  workbuddySearchCancel: 'workbuddy:search-cancel',
  workbuddySearchResult: 'workbuddy:search-result',
  workbuddyAnalysisStart: 'workbuddy:analysis-start',
  workbuddyAnalysisCancel: 'workbuddy:analysis-cancel',
  workbuddyAnalysisResult: 'workbuddy:analysis-result',
  setMathUpright: 'settings:set-math-upright',
  setExportPointsDefault: 'settings:set-export-points-default',
  getTheme: 'settings:get-theme',
  setTheme: 'settings:set-theme',
  getThemeEffectsOff: 'settings:get-theme-effects-off',
  setThemeEffectsOff: 'settings:set-theme-effects-off',
  getShortcuts: 'settings:get-shortcuts',
  setShortcuts: 'settings:set-shortcuts',
  getDefaultPreviewZoom: 'settings:get-default-preview-zoom',
  setDefaultPreviewZoom: 'settings:set-default-preview-zoom',
  exportWord: 'export:word',
  exportPdf: 'export:pdf',
  warmPdfPrinter: 'export:pdf-warm',
  defaultExportDir: 'export:default-dir',
  pdfPrintReady: 'pdf-print:ready',
  pdfLoadBundle: 'pdf-print:load-bundle',
  pdfRenderJob: 'pdf-print:render-job',
  pdfRenderDone: 'pdf-print:render-done',
  pdfRenderError: 'pdf-print:render-error',
  pdfClearJob: 'pdf-print:clear-job',
  openPath: 'shell:open-path',
  listTemplates: 'templates:list',
  reloadTemplates: 'templates:reload',
  importTemplate: 'templates:import',
  exportTemplate: 'templates:export',
  duplicateTemplate: 'templates:duplicate',
  deleteTemplate: 'templates:delete',
  savePresetLayout: 'templates:save-preset-layout',
  setWindowState: 'window:set-state',
  confirmClose: 'window:confirm-close',
  askSaveChanges: 'window:ask-save-changes',
  /** 主进程 → 渲染进程：菜单命令 */
  menuCommand: 'menu:command',
  /** 主进程 → 渲染进程：用户在有未保存修改时关闭窗口，并选择了“保存” */
  saveBeforeClose: 'window:save-before-close',
  /** 主进程 → 渲染进程：系统要求打开某个工程文件（双击文件、拖到图标上） */
  openFileRequest: 'app:open-file-request',
  kbGetStatus: 'kb:get-status',
  kbChooseDir: 'kb:choose-dir',
  kbClearDir: 'kb:clear-dir',
  kbEnsureStarted: 'kb:ensure-started',
  kbGetOverview: 'kb:get-overview',
  kbPaperPath: 'kb:paper-path',
  kbRefreshPaper: 'kb:refresh-paper'
} as const

/** 从 Word 文档新建教学案时的默认生成位置：教学案库 / Word 文档同目录 */
export type DocxCreateDirMode = 'library' | 'same-dir'

/** 从 Word 文档新建教学案时的生成位置目标 */
export type DocxCreateTarget =
  | { mode: 'library' }
  | { mode: 'same-dir' }
  | { mode: 'custom'; dir: string }

export type MenuCommand = 'new' | 'open' | 'save' | 'save-as' | 'export-word' | 'export-pdf' | 'close' | 'undo' | 'redo'

export interface CompileBookRequest {
  filePaths: string[]
  /** 保存目录；为 null 或未提供时保存到教学案库 */
  dir?: string | null
  options: CompileBookOptions
}

export interface SaveExtractedProjectRequest {
  bundle: ProjectBundle
  /** 保存目录；为 null 或未提供时保存到教学案库 */
  dir?: string | null
}

export interface OpenedProject {
  filePath: string
  bundle: ProjectBundle
  /** 是否属于外置题库 DLC 的母版试卷（不进入最近打开与教学案库） */
  isKbPaper?: boolean
}

export interface KbStatus {
  dir: string | null
  configured: boolean
  ready: boolean
  url: string | null
  error?: string
}

export interface KbPaperSummary {
  id: string
  title: string
  year: number
  academicYear: number
  semester: string
  grade: string
  district: string
  type: string
  schoolStage?: string
  count: number
  composites: number
  verified: number
  blank: number
}

export interface KbOverview {
  papers: KbPaperSummary[]
  paperTypes: Record<string, string>
  total: number
  verified: number
  untagged: number
}

export interface SaveRequest {
  /** 为 null 或 saveAs 为 true 时弹出“另存为”对话框 */
  filePath: string | null
  saveAs: boolean
  bundle: ProjectBundle
  /** 另存为对话框中的默认文件名（不含扩展名） */
  suggestedName: string
}

/** 导入 Word 的结果说明 */
/** 支持自动连接写入 MCP 配置的客户端 */
export type McpClientId = 'workbuddy' | 'antigravity' | 'claude' | 'dsh' | 'codex'

export interface McpClientStatus {
  id: McpClientId
  name: string
  found: boolean
  connected: boolean
  configPath: string
}

/** WorkBuddy / Antigravity（反重力）连接状态 */
export interface WorkBuddyStatus {
  /** 至少找到了一个支持的客户端 */
  found: boolean
  /** 至少有一个支持的客户端已写入 teaching-plan MCP 连接 */
  connected: boolean
  configPath: string
  /** 各个客户端的独立检测与连接状态 */
  clients: McpClientStatus[]
}

/** 交给 WorkBuddy / Antigravity 在组卷网搜题的一道题 */
export interface SearchQuestionPayload {
  id: string
  label: string
  keywords: string
  stem: string
  options?: string[]
  answer?: string
  origin?: string
  isChoice: boolean
  isCompositeItem?: boolean
}

export interface SearchResultEvent {
  taskId: string
  id: string
  status: SearchMatchStatus
  note?: string
  sourceTitle?: string
}

/** 交给 WorkBuddy / Antigravity 补写解析的一道题 */
export interface AnalysisQuestionPayload {
  id: string
  label: string
  promptText: string
  hasAnswer: boolean
  images?: Array<{ name: string; mime: string; data: string }>
}

export interface AnalysisResultEvent {
  taskId: string
  id: string
  analysis: RichText
  answer?: RichText
  rawAnalysis: string
  rawAnswer?: string
}

/** 交给 WorkBuddy 识别的一批图片 */
export interface WorkBuddyTaskInput {
  images: Array<{ name: string; mime: string; data: string }>
  figureCount: number
  presetId?: string
  /** 导入知识点（格式说明与检查按知识点） */
  kind?: 'questions' | 'knowledge'
}

export interface ImportReport {
  fileNames: string[]
  questionCount: number
  /** 导入知识点时：知识点的个数（提示中显示“导入 N 个知识点”） */
  knowledgeCount?: number
  warnings: string[]
}

export interface ImportedContent {
  blocks: Block[]
  assets: Record<string, Asset>
  report: ImportReport
}

/** 在对话框中选的文件（内容已读出） */
export interface PickedFile {
  name: string
  mime: string
  data: Uint8Array
}

export interface ExportRequest {
  bundle: ProjectBundle
  variants: Variant[]
  /** 同时导出知识点重点难点汇总（“(T)名称(知识点重点难点).docx”） */
  points?: boolean
  dir: string
  /** 教学案文件路径（未保存时不填）：记住这份教学案导出到的文件夹 */
  projectPath?: string | null
  /** 文件名主体，如“动态圆专题”，实际文件名为“(T)动态圆专题.docx”“(S)动态圆专题.docx” */
  baseName: string
  /** Word 不支持的图片（SVG、WebP）在界面中转成的 PNG，按原资源 ID 替换 */
  replacementAssets: Record<string, Asset>
  /** 各版本目录条目对应的实时页码（targetBlockId → 正文页码） */
  tocPageNumbers?: Partial<Record<Variant, Record<string, number>>>
}

export type PdfRenderJob =
  | { jobId: number; kind: 'variant'; variant: Variant }
  | { jobId: number; kind: 'points' }

export interface PdfLoadBundlePayload {
  project: Project
  /** 增量资源：只传输打印窗口尚未缓存的图片资产 */
  assets: Record<string, Asset>
  mathUpright: boolean
  catalog: TemplateCatalog
}

export interface ExportPdfRequest {
  bundle: ProjectBundle
  variants: Variant[]
  /** 同时导出知识点重点难点汇总（“(T)名称(知识点重点难点).pdf”） */
  points?: boolean
  dir: string
  /** 教学案文件路径（未保存时不填）：记住这份教学案导出到的文件夹 */
  projectPath?: string | null
  baseName: string
}

export interface ExportResult {
  files: string[]
}

/** 首页列表中的一项 */
export interface ProjectListItem {
  filePath: string
  /** 是否位于教学案库目录内 */
  inLibrary: boolean
  /** ok：正常；missing：最近打开过但文件已不存在；error：文件无法读取 */
  status: 'ok' | 'missing' | 'error'
  summary?: ProjectSummary
  /** 文件修改时间 */
  modifiedAt?: string
  /** 最近一次在本软件中打开的时间 */
  openedAt?: string
  sizeBytes?: number
  error?: string
}

/** 首页左侧栏“本地”中的位置 */
export interface LocalPlace {
  label: string
  path: string
  kind: 'desktop' | 'documents' | 'downloads' | 'drive'
}

/** 文件夹中的一项：子文件夹、教学案或 Word 文档 */
export interface FolderEntry {
  name: string
  path: string
  kind: 'folder' | 'project' | 'docx'
  modifiedAt?: string
  sizeBytes?: number
  /** 教学案的名称、题目数等 */
  summary?: ProjectSummary
  /** 教学案无法读取时的原因 */
  error?: string
}

export interface FolderListing {
  dir: string
  /** 上一级文件夹；已是磁盘根目录时为 null */
  parent: string | null
  entries: FolderEntry[]
}

export interface LibraryListing {
  libraryDir: string
  items: ProjectListItem[]
}

export interface GroupFileItem {
  filePath: string
  kind: 'project' | 'docx'
  inLibrary: boolean
  status: 'ok' | 'missing' | 'error'
  summary?: ProjectSummary
  modifiedAt?: string
  sizeBytes?: number
  error?: string
}

/** 用户模板文件夹中有问题、没能载入的模板 */
export interface TemplateProblem {
  /** 模板文件夹名 */
  folder: string
  message: string
}

/** 模板列表：内置模板与用户模板（“教学案库\模板”） */
export interface TemplateCatalog {
  /** 用户模板文件夹 */
  dir: string
  builtin: Array<{ id: string; name: string; description: string }>
  user: Array<{ id: string; name: string; description: string; dir: string; hasWordTemplate: boolean }>
  problems: TemplateProblem[]
  /** 用户模板的预设（界面据此登记，见 core/presets 的 setUserPresets） */
  presets: FormatPreset[]
  /** 内置预设的版式覆盖（从本机设置读取） */
  builtinOverrides?: Record<string, PresetLayoutDefaults>
}

export type SavePresetLayoutRequest =
  | { mode: 'overwrite'; targetPresetId: string; layout: PresetLayoutDefaults }
  | { mode: 'save-as'; sourcePresetId: string; name: string; layout: PresetLayoutDefaults }
  | { mode: 'reset-builtin'; targetPresetId: string }

export interface SavePresetLayoutResult {
  catalog: TemplateCatalog
  savedPresetId: string
  savedPresetName: string
  savedTemplateId: string
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export interface AppInfo {
  version: string
  /** 'win32' | 'darwin' | 'linux' 等，与 Node 的 process.platform 一致 */
  platform: string
}

/** 预加载脚本暴露给渲染进程的 API：window.api */
export interface RendererApi {
  getAppInfo(): Promise<AppInfo>
  /** 打开墨案窗口，登录后导入老教学案系统中的教案 */
  openMoanImport(): void
  /** 读取模板的默认页眉（Logo、电话、水印等） */
  getTemplateDefaults(templateId: string, presetId?: string): Promise<Result<TemplateDefaults>>
  /** 弹出“打开”对话框；用户取消时返回 null */
  openProject(): Promise<Result<OpenedProject | null>>
  openProjectAt(filePath: string): Promise<Result<OpenedProject>>
  /** 首页：列出教学案库与最近打开的教学案 */
  listProjects(): Promise<Result<LibraryListing>>
  /** 更换教学案库目录；用户取消时返回 null */
  chooseLibraryDir(): Promise<Result<string | null>>
  /** 选择一个文件夹（新建教学案或固定常用目录时用）；用户取消时返回 null */
  chooseFolder(defaultPath: string, title?: string): Promise<string | null>
  /** 读取与保存首页左侧栏的“常用目录”与“文档分组” */
  getHomeOrganization(): Promise<HomeOrganization>
  setHomeOrganization(org: HomeOrganization): Promise<HomeOrganization>
  /** 读取自定义分组中各个文档的摘要与存在状态 */
  listGroupFiles(filePaths: string[]): Promise<Result<GroupFileItem[]>>
  /** 选图片：系统文件对话框，从上次选图片的文件夹开始；取消时为空数组 */
  pickImages(multiple: boolean, title: string): Promise<PickedFile[]>
  /** 新建教学案并立即保存为文件；dir 为 null 时保存到教学案库 */
  createProject(request: { title: string; dir: string | null; templateId: string; presetId: string }): Promise<Result<OpenedProject>>
  /** 将多份教学案合订成册并保存为新教学案 */
  compileBook(request: CompileBookRequest): Promise<Result<OpenedProject>>
  /** 保存提取出的独立作业册 / 知识梳理教学案并加入到最近打开 */
  saveExtractedProject(request: SaveExtractedProjectRequest): Promise<Result<OpenedProject>>
  removeRecent(filePath: string): Promise<void>
  /** 选择一个或多个 Word 文档并识别其中的题目；用户取消时返回 null */
  /** 导入 Word：asKnowledge 时按知识点导入 */
  importDocx(presetId: string, asKnowledge?: boolean): Promise<Result<ImportedContent | null>>
  /** 选择一个 Word 文档，以其内容新建教学案；用户取消时返回 null */
  createFromDocx(
    templateId: string,
    presetId: string,
    target?: DocxCreateTarget
  ): Promise<Result<{ opened: OpenedProject; report: ImportReport } | null>>
  /** 设置：导入（从 Word 新建）时默认使用的格式预设 */
  getDefaultPreset(): Promise<string>
  setDefaultPreset(presetId: string): Promise<void>
  /** 设置：从 Word 文档新建时的默认生成位置（教学案库 / Word 文档同目录） */
  getDocxCreateDirMode(): Promise<DocxCreateDirMode>
  setDocxCreateDirMode(mode: DocxCreateDirMode): Promise<void>
  /** 首页：本地位置（桌面、文档、下载与各磁盘） */
  getLocalPlaces(): Promise<LocalPlace[]>
  listFolder(dir: string): Promise<Result<FolderListing>>
  listSubfolders(dir: string): Promise<Array<{ name: string; path: string }>>
  /** 重命名（不含扩展名）；教学案同时改文件中的名称。返回新路径 */
  renameFile(filePath: string, newStem: string): Promise<Result<string>>
  /** 删除：移到回收站 */
  trashFile(filePath: string): Promise<Result<null>>
  /** 只读取教学案（如在首页导出），不打开、不记入最近打开 */
  readProject(filePath: string): Promise<Result<ProjectBundle>>
  /** 以指定的 Word 文档新建教学案 */
  createFromDocxAt(
    filePath: string,
    templateId: string,
    presetId: string,
    target?: DocxCreateTarget
  ): Promise<Result<{ opened: OpenedProject; report: ImportReport }>>
  /** 设置：用户保存的选项间距方案（所有教学案通用） */
  getOptionStopSchemes(): Promise<OptionStopScheme[]>
  setOptionStopSchemes(schemes: OptionStopScheme[]): Promise<OptionStopScheme[]>
  /** 导出的默认位置：工程文件所在文件夹，未保存时为教学案库 */
  defaultExportDir(projectPath: string | null): Promise<string>
  /** 目标位置已存在的同名文件 */
  exportCheck(dir: string, baseName: string, variants: Variant[], points?: boolean, formats?: ExportFormat[]): Promise<string[]>
  /** 设置：导出 Word 时是否默认勾选“知识点重点难点汇总”（默认不勾） */
  getExportPointsDefault(): Promise<boolean>
  setExportPointsDefault(on: boolean): Promise<void>
  /** 设置：公式中的字母用正体（不倾斜），预览与导出都按它；默认是 */
  getMathUpright(): Promise<boolean>
  /** AI 自动识别（WorkBuddy / Antigravity MCP）：连接状态、写入 / 移除连接配置 */
  workbuddyStatus(): Promise<WorkBuddyStatus>
  workbuddyConnect(client?: McpClientId): Promise<Result<WorkBuddyStatus>>
  workbuddyDisconnect(client?: McpClientId): Promise<WorkBuddyStatus>
  /** 登记待识别的图片（同一时间一批），返回任务 ID；结果由 onWorkbuddyResult 送回 */
  workbuddyStart(input: WorkBuddyTaskInput): Promise<string>
  workbuddyUpdate(taskId: string, figureCount: number): Promise<void>
  workbuddyCancel(taskId: string): Promise<void>
  onWorkbuddyResult(handler: (result: { taskId: string; text: string }) => void): () => void
  /** 让 WorkBuddy 把插图重绘为 SVG：登记插图（图号、图片），每收到一张由 onWorkbuddyRedrawResult 送回（已检查、净化） */
  workbuddyRedrawStart(figures: Array<{ n: number; mime: string; data: string; width: number; height: number; fontSize?: number; stroke?: number; thin?: number; arrowWidth?: number; arrowHeight?: number }>): Promise<string>
  workbuddyRedrawCancel(taskId: string): Promise<void>
  onWorkbuddyRedrawResult(handler: (result: { taskId: string; figure: number; svg: string }) => void): () => void
  /** 让 Antigravity / WorkBuddy 操作浏览器去组卷网搜题并加入试题篮 */
  workbuddySearchStart(input: { docTitle: string; questions: SearchQuestionPayload[] }): Promise<string>
  workbuddySearchCancel(taskId: string): Promise<void>
  onWorkbuddySearchResult(handler: (result: SearchResultEvent) => void): () => void
  /** 让 Antigravity / WorkBuddy 为题目补写解析 */
  workbuddyAnalysisStart(input: { docTitle: string; questions: AnalysisQuestionPayload[] }): Promise<string>
  workbuddyAnalysisCancel(taskId: string): Promise<void>
  onWorkbuddyAnalysisResult(handler: (result: AnalysisResultEvent) => void): () => void
  setMathUpright(on: boolean): Promise<void>
  /** 设置：界面配色主题 */
  getTheme(): Promise<ThemeId>
  setTheme(id: ThemeId): Promise<void>
  /** 设置：风格主题中关掉的动效 */
  getThemeEffectsOff(): Promise<ThemeEffectsOff>
  setThemeEffectsOff(value: ThemeEffectsOff): Promise<void>
  /** 设置：自定义快捷键映射 */
  getShortcuts(): Promise<ShortcutMap>
  setShortcuts(shortcuts: ShortcutMap): Promise<ShortcutMap>
  /** 设置：默认预览窗格缩放倍数（1 = 100% 自适应窗口） */
  getDefaultPreviewZoom(): Promise<number>
  setDefaultPreviewZoom(factor: number): Promise<number>
  exportWord(request: ExportRequest): Promise<Result<ExportResult>>
  exportPdf(request: ExportPdfRequest): Promise<Result<ExportResult>>
  /** 预先唤醒后台 PDF 打印窗口（不阻塞调用方） */
  warmPdfPrinter(): void
  /** 隐藏 PDF 打印窗口专用通道 */
  notifyPdfPrintReady(): void
  notifyPdfRenderDone(jobId: number): void
  notifyPdfRenderError(jobId: number, error: string): void
  onPdfLoadBundle(handler: (payload: PdfLoadBundlePayload) => void): () => void
  onPdfRenderJob(handler: (job: PdfRenderJob) => void): () => void
  onPdfClearJob(handler: () => void): () => void
  /** 用系统默认程序打开文件（如 Word） */
  openPath(path: string): Promise<string | null>
  revealInFolder(filePath: string): void
  /** 保存；用户在“另存为”对话框中取消时返回 null，否则返回实际保存路径 */
  saveProject(request: SaveRequest): Promise<Result<string | null>>
  /** 启动时通过命令行（如双击 .tplan 文件）传入的工程路径 */
  getStartupFile(): Promise<string | null>
  /** title / dirty：当前标签页（标题栏）；dirtyTitles：所有未保存的教学案（关闭窗口时提示） */
  setWindowState(state: { title: string; dirty: boolean; dirtyTitles: string[] }): void
  /** 关闭有未保存修改的标签页时询问：保存、不保存、取消 */
  askSaveChanges(title: string): Promise<'save' | 'discard' | 'cancel'>
  /** 渲染进程确认可以关闭窗口（已保存或用户放弃修改） */
  confirmClose(): void
  /** 模板：列出内置与用户模板（启动时主进程已读取用户模板） */
  listTemplates(): Promise<TemplateCatalog>
  /** 重新读取用户模板文件夹（老师改了 preset.json 之后） */
  reloadTemplates(): Promise<TemplateCatalog>
  /** 选择模板压缩包导入；取消时返回 null */
  importTemplate(): Promise<Result<TemplateCatalog | null>>
  /** 把一个模板（内置或自制）导出为压缩包；取消时返回 null */
  exportTemplate(presetId: string): Promise<Result<string | null>>
  /** 复制为新的自制模板，返回更新后的列表 */
  duplicateTemplate(presetId: string): Promise<Result<TemplateCatalog>>
  /** 删除自制模板（文件夹移到回收站） */
  deleteTemplate(presetId: string): Promise<Result<TemplateCatalog>>
  /** 从编辑器的“版式设置”保存预设（覆盖已有预设、另存为新自制预设或恢复内置默认） */
  savePresetLayout(req: SavePresetLayoutRequest): Promise<Result<SavePresetLayoutResult>>
  onMenuCommand(handler: (command: MenuCommand) => void): () => void
  onSaveBeforeClose(handler: () => void): () => void
  onOpenFileRequest(handler: (filePath: string) => void): () => void
  kbGetStatus(): Promise<KbStatus>
  kbChooseDir(): Promise<Result<KbStatus | null>>
  kbClearDir(): Promise<KbStatus>
  kbEnsureStarted(): Promise<Result<KbStatus>>
  kbGetOverview(forceRefresh?: boolean): Promise<Result<KbOverview>>
  kbPaperPath(paperId: string): Promise<Result<string>>
  kbRefreshPaper(paperId?: string): Promise<void>
}
