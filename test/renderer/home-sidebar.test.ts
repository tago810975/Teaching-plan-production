import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_HOME_ORGANIZATION, type HomeOrganization } from '@shared/home-groups'
import { DEFAULT_SHORTCUTS } from '@shared/shortcuts'
import { FileTable, type FileActions, type FileItem } from '../../src/renderer/src/home/FileTable'
import { GroupsGridView } from '../../src/renderer/src/home/GroupsGridView'
import { HomeSidebar } from '../../src/renderer/src/home/HomeSidebar'
import { HomeScreen } from '../../src/renderer/src/home/HomeScreen'
import { SettingsDialog } from '../../src/renderer/src/home/SettingsDialog'
import { CreateFromDocxDialog, parentDirOf } from '../../src/renderer/src/home/CreateFromDocxDialog'

const noop = (): void => {}

describe('首页左侧栏：常用目录挂载与自定义虚拟分组', () => {
  it('空状态下渲染教学案库可展开节点、常用目录提示、文档分组提示与本地目录', () => {
    const html = renderToStaticMarkup(
      createElement(HomeSidebar, {
        view: { kind: 'recent' },
        places: [{ label: '桌面', path: 'C:\\Users\\t\\Desktop', kind: 'desktop' }],
        libraryDir: 'D:\\教学案库',
        organization: EMPTY_HOME_ORGANIZATION,
        onView: noop,
        onNew: noop,
        onCreateFromDocx: noop,
        onOpenOther: noop,
        onTemplates: noop,
        onSettings: noop
      })
    )

    expect(html).toContain('教学案库')
    expect(html).toContain('常用目录')
    expect(html).toContain('暂无常用目录')
    expect(html).toContain('文档分组')
    expect(html).toContain('暂无分组')
    expect(html).toContain('<svg')
    expect(html).toContain('本地')
    expect(html).toContain('桌面')
  })

  it('有常用目录与文档分组时渲染自定义别名、叶目录回退名及分组文档计数与选中态', () => {
    const org: HomeOrganization = {
      pinnedFolders: [
        { id: 'pf-1', path: 'E:\\OneDrive\\墨帝\\教案\\2026秋\\高二敏思', label: '高二秋·敏思' },
        { id: 'pf-2', path: 'D:\\物理教辅\\电磁学' }
      ],
      docGroups: [
        { id: 'grp-1', name: '电磁感应专题', files: ['E:\\a.tplan', 'E:\\b.tplan', 'D:\\c.docx'] },
        { id: 'grp-2', name: '本周待修改', files: [] }
      ]
    }

    const html = renderToStaticMarkup(
      createElement(HomeSidebar, {
        view: { kind: 'group', groupId: 'grp-1' },
        places: [{ label: '本地磁盘 (E:)', path: 'E:\\', kind: 'drive' }],
        libraryDir: 'D:\\教学案库',
        organization: org,
        onView: noop,
        onNew: noop,
        onCreateFromDocx: noop,
        onOpenOther: noop,
        onTemplates: noop,
        onSettings: noop
      })
    )

    expect(html).toContain('高二秋·敏思')
    expect(html).toContain('电磁学')
    expect(html).toContain('电磁感应专题')
    expect(html).toContain('<span class="home-group-count">3</span>')
    expect(html).toContain('本周待修改')
    expect(html).toContain('<span class="home-group-count">0</span>')
    expect(html).toContain('folder-row home-group-row is-active')

    const overviewHtml = renderToStaticMarkup(
      createElement(HomeSidebar, {
        view: { kind: 'groups-overview' },
        places: [],
        libraryDir: 'D:\\教学案库',
        organization: org,
        onView: noop,
        onNew: noop,
        onCreateFromDocx: noop,
        onOpenOther: noop,
        onTemplates: noop,
        onSettings: noop
      })
    )
    expect(overviewHtml).toContain('class="home-section-link is-active"')
  })
})

describe('文档分组棋盘总览视图 GroupsGridView', () => {
  it('按棋盘格渲染文件夹卡片、计数、新建卡片并支持名称筛选', () => {
    const groups = [
      { id: 'g1', name: '电磁感应', files: ['a.tplan', 'b.tplan'] },
      { id: 'g2', name: '交变电流', files: [] }
    ]

    const html = renderToStaticMarkup(
      createElement(GroupsGridView, {
        groups,
        query: '',
        onOpenGroup: noop,
        onCreateGroup: noop,
        onRenameGroup: noop,
        onDeleteGroup: noop,
        onMoveGroup: noop,
        onAddFileToGroup: noop
      })
    )
    expect(html).toContain('class="groups-grid"')
    expect(html).toContain('data-group-id="g1"')
    expect(html).toContain('data-group-id="g2"')
    expect(html).toContain('电磁感应')
    expect(html).toContain('2 个文档')
    expect(html).toContain('交变电流')
    expect(html).toContain('空分组')
    expect(html).toContain('新建分组')

    const filteredHtml = renderToStaticMarkup(
      createElement(GroupsGridView, {
        groups,
        query: '交变',
        onOpenGroup: noop,
        onCreateGroup: noop,
        onRenameGroup: noop,
        onDeleteGroup: noop,
        onMoveGroup: noop,
        onAddFileToGroup: noop
      })
    )
    expect(filteredHtml).toContain('交变电流')
    expect(filteredHtml).not.toContain('电磁感应')
    expect(filteredHtml).not.toContain('新建分组')
  })
})

describe('首页文件列表：分组单独成列、拖拽支持、排序表头与时间分布', () => {
  const actions: FileActions = {
    open: vi.fn(),
    exportWord: vi.fn(),
    createFromDocx: vi.fn(),
    rename: async () => null,
    remove: vi.fn(),
    forget: vi.fn(),
    openGroup: vi.fn(),
    removeFromGroup: vi.fn()
  }

  const now = new Date()
  const items: FileItem[] = [
    {
      path: 'E:\\Docs\\文件夹',
      kind: 'folder',
      name: '文件夹',
      fileName: '文件夹',
      status: 'ok'
    },
    {
      path: 'E:\\Docs\\自感.tplan',
      kind: 'project',
      name: '自感与涡流',
      fileName: '自感.tplan',
      status: 'ok',
      questionCount: 12,
      modifiedAt: now.toISOString(),
      groups: [{ id: 'grp-1', name: '电磁感应专题' }]
    },
    {
      path: 'E:\\Docs\\丢失.tplan',
      kind: 'project',
      name: '丢失',
      fileName: '丢失.tplan',
      status: 'missing'
    }
  ]

  it('在非分组视图把“分组”放在“题目”列左侧单独成列，且按修改时间排序时展示时间分布标题行', () => {
    const html = renderToStaticMarkup(
      createElement(FileTable, {
        items,
        actions,
        showLocation: false,
        emptyText: '空',
        sort: { field: 'modifiedAt', dir: 'desc' },
        onSortChange: noop
      })
    )

    // 表头列顺序：名称 → 分组 → 题目 → 修改时间（无左侧勾选框列）
    const thGroup = html.indexOf('class="home-col-groups">分组</th>')
    const thCount = html.indexOf('class="num">题目</th>')
    expect(thGroup).toBeGreaterThan(-1)
    expect(thCount).toBeGreaterThan(thGroup)
    expect(html).not.toContain('home-col-check')
    expect(html).not.toContain('home-row-check')
    expect(html).not.toContain('type="checkbox"')

    // 时间分布行 colSpan 应包含名称列、分组列、题目列、修改时间列、操作列，共 5 列
    expect(html).toContain('<tr class="home-time-group"><td colSpan="5">')

    // 行内单元格顺序：分组列紧挨在题目数量列左侧，且标签位于 .home-row-groups-cell 中
    const tdGroup = html.indexOf('<td class="home-row-groups-cell"><div class="home-row-groups"><button type="button" class="home-group-tag"')
    const tdCount = html.indexOf('<td class="num">12</td>')
    expect(tdGroup).toBeGreaterThan(-1)
    expect(tdCount).toBeGreaterThan(tdGroup)

    // 时间分布行与可排序表头箭头
    expect(html).toContain('class="home-time-group"')
    expect(html).toContain('今天')
    expect(html).toContain('修改时间<span class="home-sort-arrow"> ↓</span>')

    // 正常文件与文件夹可拖拽，失效文件不可拖拽
    expect(html.match(/draggable="true"/g)?.length).toBe(2)
  })

  it('在虚拟分组视图中隐藏独立分组列', () => {
    const html = renderToStaticMarkup(
      createElement(FileTable, {
        items: [items[1]!],
        actions,
        showLocation: true,
        activeGroupName: '电磁感应专题',
        emptyText: '空'
      })
    )

    expect(html).not.toContain('home-col-groups')
    expect(html).not.toContain('home-group-tag')
  })

  it('赤黑主题下悬浮已选中的左侧栏条目不会强制把文字改成白色，且常用目录/文档分组栏位带动态悬停背景', () => {
    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    expect(css).not.toMatch(/:root\[data-theme='noir'\]\s*:is\(\.home-nav-item,\s*\.folder-row,\s*\.outline-item\):hover/)
    expect(css).toContain(":is(.home-nav-item:not(.is-active), .home-section-toggle, .home-section-link:not(.is-active), .folder-row:not(.is-active), .outline-item:not(.is-selected)):hover :is(*:not(.outline-grade))")
  })
})

describe('主页设置弹窗三列加宽网格布局 SettingsDialog', () => {
  it('将设置项放入三列 .settings-grid（含默认预览缩放与快捷键设置）并匹配 app.css 网格规则', () => {
    const g = globalThis as unknown as Record<string, unknown>
    const prevWin = g['window']
    const prevDoc = g['document']
    g['window'] = {
      api: {
        getMathUpright: async () => true,
        getDefaultPreviewZoom: async () => 1,
        getShortcuts: async () => ({ ...DEFAULT_SHORTCUTS })
      }
    }
    g['document'] = {
      documentElement: {
        dataset: { theme: 'slate', fxOff: '' }
      }
    }

    let html = ''
    try {
      html = renderToStaticMarkup(
        createElement(SettingsDialog, {
          libraryDir: 'D:\\教学案库',
          onLibraryChanged: async () => {},
          onClose: noop
        })
      )
    } finally {
      if (prevWin === undefined) delete g['window']
      else g['window'] = prevWin
      if (prevDoc === undefined) delete g['document']
      else g['document'] = prevDoc
    }

    expect(html).toContain('class="dialog settings-dialog"')
    expect(html).toContain('class="settings-grid"')
    for (const legend of ['配色', 'AI 自动识别（MCP 连接）', '教学案库', '预览', '导入', '公式', '导出 Word', '快捷键']) {
      expect(html).toContain(`<legend>${legend}</legend>`)
    }
    expect(html).toContain('默认缩放倍数')
    expect(html).toContain('Word 新建默认位置')
    expect(html).toContain('Word 文档同目录')
    expect(html).toContain('100%（自适应窗口）')
    expect(html).toContain('150%')
    expect(html).toContain('settings-shortcuts-group')
    expect(html).toContain('settings-shortcuts-list')
    expect(html).toContain('恢复默认')
    for (const label of ['预览放大', '预览缩小', '还原初始比例', '预览左移', '预览右移', '题目复制', '题目剪切', '题目粘贴', '撤销', '重做']) {
      expect(html).toContain(label)
    }
    expect(html).toContain('Ctrl + +')
    expect(html).toContain('Ctrl + -')
    expect(html).toContain('Alt + +')
    expect(html).toContain('Alt + -')

    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    const dialogRule = /\.settings-dialog\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const gridRule = /\.settings-grid\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(dialogRule).toContain('1140px')
    expect(gridRule).toContain('display: grid')
    expect(gridRule).toContain('repeat(3, minmax(0, 1fr))')
  })
})

describe('主题学案图标配色与首页 Word 文件开关', () => {
  it('7 套主题各自配置 --project-icon-bg / --project-icon-fg，且 .file-icon--project 与 .tab-icon--doc 均读取变量', () => {
    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    const projectRule = /\.file-icon--project\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const tabRule = /\.tab-icon--doc\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(projectRule).toContain('var(--project-icon-bg)')
    expect(projectRule).toContain('var(--project-icon-fg)')
    expect(tabRule).toContain('var(--project-icon-bg)')
    expect(tabRule).toContain('var(--project-icon-fg)')

    const bgMatches = [...css.matchAll(/--project-icon-bg:\s*(#[0-9a-fA-F]+)/g)].map((m) => m[1]!.toLowerCase())
    expect(bgMatches).toHaveLength(7)
    expect(new Set(bgMatches).size).toBe(7)
    expect(css).toContain(":root[data-theme='tide'] .tab.is-active .tab-icon--doc")
  })

  it('首页顶部操作栏渲染“显示 Word 文件”勾选项并随状态受控切换', () => {
    const g = globalThis as unknown as Record<string, unknown>
    const prevWin = g['window']
    g['window'] = {
      api: {
        getLocalPlaces: async () => [],
        getHomeOrganization: async () => EMPTY_HOME_ORGANIZATION,
        listProjects: async () => ({ ok: true, value: { libraryDir: 'D:\\教学案库', items: [] } })
      }
    }
    let html = ''
    try {
      html = renderToStaticMarkup(
        createElement(HomeScreen, {
          openPaths: [],
          onOpen: noop,
          onOpenOther: async () => false,
          onNew: noop,
          onOpenDemo: noop,
          onRename: async () => null,
          onCreateFromDocx: noop
        })
      )
    } finally {
      if (prevWin === undefined) delete g['window']
      else g['window'] = prevWin
    }

    expect(html).toContain('class="checkbox home-word-toggle"')
    expect(html).toContain('显示 Word 文件')
    expect(html).toContain('按打开时间')
  })

  it('CreateFromDocxDialog 渲染生成位置选择器并正确提取 Word 所在目录', () => {
    const html = renderToStaticMarkup(
      createElement(CreateFromDocxDialog, {
        filePath: 'D:\\资料\\电磁感应\\6.电磁感应.docx',
        onChoose: async () => {},
        onCancel: noop
      })
    )
    expect(html).toContain('6.电磁感应.docx')
    expect(html).toContain('生成位置')
    expect(html).toContain('教学案库')
    expect(html).toContain('Word 文档同目录')
    expect(html).toContain('其他文件夹…')

    expect(parentDirOf('D:\\资料\\6.电磁感应.docx')).toBe('D:\\资料')
    expect(parentDirOf('D:\\6.电磁感应.docx')).toBe('D:\\')
    expect(parentDirOf('/Users/teacher/6.docx')).toBe('/Users/teacher')
    expect(parentDirOf('/6.docx')).toBe('/')
    expect(parentDirOf('6.docx')).toBe('')
  })
})
