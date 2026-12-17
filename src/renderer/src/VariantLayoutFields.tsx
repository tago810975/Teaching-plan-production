import { layoutKeys, resolveLayout, type LayoutSource } from '@core/model/variant-layout'
import type { VariantLayout } from '@core/model/types'
import './styles/variant-layout.css'

const versions = ['teacher', 'student'] as const
const names = { teacher: '教案', student: '学案' }

function Lines({ values, label, change }: { values: number[]; label: string; change: (value: number) => void }) {
  const value = values[0] ?? 0
  const mixed = values.some(v => v !== value)
  const set = (n: number) => change(Math.min(40, Math.max(0, Math.round(n))))
  return (
    <span className="variant-lines">
      <button type="button" aria-label={label + '减少一行'} disabled={!mixed && value <= 0} onClick={() => set(value - 1)}>−</button>
      <input type="number" aria-label={label + '（行）'} min={0} max={40} placeholder="—"
        value={mixed ? '' : value} title={mixed ? '所选行数不同，修改后统一' : label}
        onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) set(e.target.valueAsNumber) }} />
      <button type="button" aria-label={label + '增加一行'} disabled={!mixed && value >= 40} onClick={() => set(value + 1)}>+</button>
    </span>
  )
}

/** 每次只发送一个字段，保留另一版以及批量选择中的其他差异。 */
export function VariantLayoutFields({ layouts, onChange, prefix = '', compact = false }: {
  layouts: LayoutSource[]
  onChange: (patch: VariantLayout) => void
  prefix?: string
  compact?: boolean
}) {
  const resolved = versions.map(v => layouts.map(l => resolveLayout(l, v)))
  return (
    <span className={compact ? 'variant-layout variant-layout--compact' : 'variant-layout'}>
      <span>{compact ? '版本' : '留白（行）'}</span><strong>教案</strong><strong>学案</strong>
      <span>{compact ? '段前（行）' : '前留白'}</span>
      {versions.map((v, i) => (
        <Lines key={v} label={prefix + names[v] + '前留白'} values={resolved[i]!.map(l => l.spaceBeforeLines)}
          change={n => onChange({ [layoutKeys[v].before]: n })} />
      ))}
      <span>{compact ? '段后（行）' : '后留白'}</span>
      {versions.map((v, i) => (
        <Lines key={v} label={prefix + names[v] + '后留白'} values={resolved[i]!.map(l => l.spaceAfterLines)}
          change={n => onChange({ [layoutKeys[v].after]: n })} />
      ))}
      {compact ? <span title="从新的一页开始">换页</span> : <span>从新的一页开始</span>}
      {versions.map((v, i) => {
        const rows = resolved[i]!
        const checked = rows[0]?.pageBreakBefore ?? false
        const mixed = rows.some(l => l.pageBreakBefore !== checked)
        return <input key={v} type="checkbox" aria-label={prefix + names[v] + '换页'} title={names[v] + '换页'}
          ref={el => { if (el) el.indeterminate = mixed }} checked={!mixed && checked}
          onChange={e => onChange({ [layoutKeys[v].page]: e.target.checked })} />
      })}
    </span>
  )
}
