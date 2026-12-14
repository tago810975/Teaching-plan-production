/** 保留原始错误消息，具体业务的提示前缀由调用方添加。 */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Word 导入和文档导出共用的占用判定。工程替换还需单独对 EACCES 重试。 */
export function isFileBusy(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code
  return code === 'EBUSY' || code === 'EPERM'
}
