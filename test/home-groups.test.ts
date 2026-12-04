import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createEmptyBundle } from '@core/model/factory'
import {
  addFilesToGroup,
  addPinnedFolder,
  applyFileGroupsBatch,
  createDocGroup,
  deleteDocGroup,
  EMPTY_HOME_ORGANIZATION,
  folderLeafName,
  groupsContainingFile,
  isFolderPinned,
  moveDocGroup,
  movePinnedFolder,
  normalizePathKey,
  removeFileFromGroup,
  removeFilesFromGroup,
  removePathFromOrganization,
  removePinnedFolder,
  renameDocGroup,
  renamePathInOrganization,
  renamePinnedFolder,
  reorderDocGroup,
  reorderDocGroups,
  sanitizeHomeOrganization,
  setFileGroups
} from '@shared/home-groups'
import { describeGroupFiles } from '../src/main/files'
import { writeProjectFile } from '../src/main/project-io'

describe('首页常用目录与虚拟分组数据操作', () => {
  it('路径归一化与目录末级名解析', () => {
    expect(normalizePathKey('E:\\OneDrive\\墨帝\\高二敏思\\')).toBe('e:/onedrive/墨帝/高二敏思')
    expect(normalizePathKey('e:/OneDrive/墨帝/高二敏思')).toBe('e:/onedrive/墨帝/高二敏思')
    expect(normalizePathKey('E:\\')).toBe('e:')
    expect(folderLeafName('E:\\OneDrive\\墨帝\\高二敏思\\')).toBe('高二敏思')
    expect(folderLeafName('E:\\')).toBe('E:\\')
  })

  it('sanitizeHomeOrganization 清洗畸形输入、去重路径并移除空白别名', () => {
    const clean = sanitizeHomeOrganization({
      pinnedFolders: [
        null,
        { id: '', path: '   ' },
        { id: 'p1', path: 'E:\\OneDrive\\高二敏思', label: '  高二秋·敏思  ' },
        { id: 'p2', path: 'e:/OneDrive/高二敏思/', label: '重复路径应忽略' },
        { id: 'p3', path: 'D:\\教辅', label: '教辅' } // 与末级同名时自动省略 label
      ],
      docGroups: [
        'bad',
        { id: 'g1', name: '  ', files: ['a.tplan'] },
        {
          id: 'g2',
          name: ' 电磁感应专题 ',
          files: ['E:\\Docs\\A.tplan', 'e:/Docs/a.tplan', '', 123, 'D:\\Word\\B.docx']
        },
        { id: 'g2', name: '重复ID分组应忽略', files: [] }
      ]
    })

    expect(clean.pinnedFolders).toEqual([
      { id: 'p1', path: 'E:\\OneDrive\\高二敏思', label: '高二秋·敏思' },
      { id: 'p3', path: 'D:\\教辅' }
    ])
    expect(clean.docGroups).toEqual([
      {
        id: 'g2',
        name: '电磁感应专题',
        files: ['E:\\Docs\\A.tplan', 'D:\\Word\\B.docx']
      }
    ])
  })

  it('常用目录的添加、去重、改名、排序与取消固定', () => {
    const r1 = addPinnedFolder(EMPTY_HOME_ORGANIZATION, 'E:\\OneDrive\\高二敏思')
    expect(r1.added).toBe(true)
    const rDup = addPinnedFolder(r1.org, 'e:/OneDrive/高二敏思/')
    expect(rDup.added).toBe(false)
    expect(isFolderPinned(r1.org, 'E:\\ONEDRIVE\\高二敏思')).toEqual(r1.folder)

    const r2 = addPinnedFolder(r1.org, 'D:\\教辅资料', '教辅')
    let org = renamePinnedFolder(r2.org, r1.folder.id, '高二秋·敏思')
    expect(org.pinnedFolders[0]!.label).toBe('高二秋·敏思')

    org = movePinnedFolder(org, r2.folder.id, -1)
    expect(org.pinnedFolders.map((p) => p.id)).toEqual([r2.folder.id, r1.folder.id])

    // 改回空白或与目录名相同则恢复默认显示名
    org = renamePinnedFolder(org, r1.folder.id, '   ')
    expect(org.pinnedFolders[1]!.label).toBeUndefined()

    org = removePinnedFolder(org, r1.folder.id)
    expect(org.pinnedFolders.map((p) => p.id)).toEqual([r2.folder.id])
  })

  it('虚拟分组的创建、改名、排序、增删文档与全局分配', () => {
    const c1 = createDocGroup(EMPTY_HOME_ORGANIZATION, '电磁感应')!
    const c2 = createDocGroup(c1.org, '交流电')!
    expect(createDocGroup(c2.org, '   ')).toBeNull()

    let org = renameDocGroup(c2.org, c1.group.id, '电磁感应专题')
    expect(org.docGroups[0]!.name).toBe('电磁感应专题')

    org = moveDocGroup(org, c2.group.id, -1)
    expect(org.docGroups.map((g) => g.id)).toEqual([c2.group.id, c1.group.id])

    org = addFilesToGroup(org, c1.group.id, ['E:\\A.tplan', 'e:/a.tplan', 'D:\\B.docx'])
    expect(org.docGroups.find((g) => g.id === c1.group.id)!.files).toEqual(['E:\\A.tplan', 'D:\\B.docx'])

    // 一稿可同时归属多个分组
    org = setFileGroups(org, 'E:\\A.tplan', [c1.group.id, c2.group.id])
    expect(groupsContainingFile(org, 'e:/a.tplan').map((g) => g.name)).toEqual(['交流电', '电磁感应专题'])

    org = removeFileFromGroup(org, c2.group.id, 'E:\\A.tplan')
    expect(groupsContainingFile(org, 'E:\\A.tplan').map((g) => g.id)).toEqual([c1.group.id])

    // 重命名与删除磁盘文件时同步更新
    const renamed = renamePathInOrganization(org, 'E:\\A.tplan', 'E:\\A-新版.tplan')
    expect(renamed.changed).toBe(true)
    expect(renamed.org.docGroups.find((g) => g.id === c1.group.id)!.files).toEqual(['E:\\A-新版.tplan', 'D:\\B.docx'])

    const removed = removePathFromOrganization(renamed.org, 'E:\\A-新版.tplan')
    expect(removed.changed).toBe(true)
    expect(removed.org.docGroups.find((g) => g.id === c1.group.id)!.files).toEqual(['D:\\B.docx'])

    org = deleteDocGroup(removed.org, c2.group.id)
    expect(org.docGroups.map((g) => g.id)).toEqual([c1.group.id])
  })

  it('支持分组拖拽重排、批量移出与多文档批量加入/移出分组', () => {
    const c1 = createDocGroup(EMPTY_HOME_ORGANIZATION, '分组甲')!
    const c2 = createDocGroup(c1.org, '分组乙')!
    const c3 = createDocGroup(c2.org, '分组丙')!
    let org = c3.org

    // reorderDocGroup：把分组丙拖到分组甲位置
    org = reorderDocGroup(org, c3.group.id, c1.group.id)
    expect(org.docGroups.map((g) => g.name)).toEqual(['分组丙', '分组甲', '分组乙'])

    // reorderDocGroups：按完整顺序重写并兜底保留未列出的分组
    org = reorderDocGroups(org, [c2.group.id, c1.group.id])
    expect(org.docGroups.map((g) => g.name)).toEqual(['分组乙', '分组甲', '分组丙'])

    // applyFileGroupsBatch：批量把多份文档加入多个分组、从指定分组移出，未涉及的分组保持原样
    org = addFilesToGroup(org, c3.group.id, ['E:\\A.tplan', 'E:\\Keep.tplan'])
    org = applyFileGroupsBatch(org, ['E:\\A.tplan', 'E:\\B.tplan'], [c1.group.id, c2.group.id], [c3.group.id])
    expect(org.docGroups.find((g) => g.id === c1.group.id)!.files).toEqual(['E:\\A.tplan', 'E:\\B.tplan'])
    expect(org.docGroups.find((g) => g.id === c2.group.id)!.files).toEqual(['E:\\A.tplan', 'E:\\B.tplan'])
    expect(org.docGroups.find((g) => g.id === c3.group.id)!.files).toEqual(['E:\\Keep.tplan'])

    // removeFilesFromGroup：一次性从单个分组移出多份文档（大小写/斜杠不敏感）
    org = removeFilesFromGroup(org, c1.group.id, ['e:/a.tplan', 'E:\\B.tplan'])
    expect(org.docGroups.find((g) => g.id === c1.group.id)!.files).toEqual([])
  })
})

describe('describeGroupFiles 批量读取分组文档状态', () => {
  it('正确识别 .tplan 摘要、.docx、损坏工程及失效路径', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tp-group-files-'))
    const libDir = join(dir, '库')
    const validPath = join(libDir, '自感.tplan')
    const docxPath = join(dir, '习题.docx')
    const brokenPath = join(dir, '损坏.tplan')
    const missingPath = join(dir, '不存在.tplan')

    const { mkdir } = await import('node:fs/promises')
    await mkdir(libDir, { recursive: true })
    const b = createEmptyBundle()
    b.project.meta.title = '自感与涡流'
    await writeProjectFile(validPath, b, '0.4.0')
    await writeFile(docxPath, 'word')
    await writeFile(brokenPath, 'not-a-zip')

    const items = await describeGroupFiles([validPath, docxPath, brokenPath, missingPath], libDir)
    expect(items).toHaveLength(4)

    expect(items[0]).toMatchObject({
      filePath: validPath,
      kind: 'project',
      inLibrary: true,
      status: 'ok'
    })
    expect(items[0]!.summary?.title).toBe('自感与涡流')

    expect(items[1]).toMatchObject({
      filePath: docxPath,
      kind: 'docx',
      inLibrary: false,
      status: 'ok'
    })

    expect(items[2]).toMatchObject({
      filePath: brokenPath,
      kind: 'project',
      inLibrary: false,
      status: 'error'
    })
    expect(items[2]!.error).toBeDefined()

    expect(items[3]).toMatchObject({
      filePath: missingPath,
      kind: 'project',
      inLibrary: false,
      status: 'missing'
    })
  })
})
