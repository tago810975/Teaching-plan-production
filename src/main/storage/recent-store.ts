import { app } from 'electron'
import { join } from 'node:path'
import { pathKey } from '../file-io'
import { createJsonStore } from './json-store'

const MAX_RECENT = 30

interface RecentEntry {
  filePath: string
  openedAt: string
}

const store = createJsonStore<RecentEntry[]>(() => join(app.getPath('userData'), 'recent.json'), () => [])
export const readRecent = store.read

export async function addRecent(filePath: string): Promise<void> {
  const key = pathKey(filePath)
  await store.update(list => [
    { filePath, openedAt: new Date().toISOString() },
    ...list.filter(e => pathKey(e.filePath) !== key)
  ].slice(0, MAX_RECENT))
  app.addRecentDocument(filePath)
}

export async function removeRecent(filePath: string): Promise<void> {
  const key = pathKey(filePath)
  await store.update(list => list.filter(e => pathKey(e.filePath) !== key))
}

export async function renameRecent(from: string, to: string): Promise<void> {
  const key = pathKey(from)
  await store.update(list => list.map(e => pathKey(e.filePath) === key ? { ...e, filePath: to } : e))
}
