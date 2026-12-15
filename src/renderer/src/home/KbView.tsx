import { useCallback, useEffect, useMemo, useState } from 'react'
import { Database, Files, FileText, FolderOpen, GraduationCap, RefreshCw, RotateCcw, School } from 'lucide-react'
import type { KbOverview, KbPaperSummary, KbStatus } from '@shared/ipc'
import { CollageText } from '../theme/CollageText'

const GRADES = ['高一', '高二', '高三'] as const
const SCHOOL_STAGES = [
  '开学考',
  '第一次月考',
  '期中考试',
  '第二次月考',
  '期末考试',
  '其他（待核对）'
] as const

interface Props {
  refreshNonce: number
  saveNonce: number
  onOpenPaper: (filePath: string) => void
  onOpenSettings: () => void
}

function paperIcon(type: string) {
  if (type === 'school') return <School size={24} strokeWidth={1.65} />
  if (type === 'gaokao') return <GraduationCap size={24} strokeWidth={1.65} />
  if (type === 'mock_union') return <Files size={24} strokeWidth={1.65} />
  return <FileText size={24} strokeWidth={1.65} />
}

export function KbView({ refreshNonce, saveNonce, onOpenPaper, onOpenSettings }: Props) {
  const [status, setStatus] = useState<KbStatus | null>(null)
  const [overview, setOverview] = useState<KbOverview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openingId, setOpeningId] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [grade, setGrade] = useState('')
  const [type, setType] = useState('')
  const [schoolStage, setSchoolStage] = useState('')
  const [academicYear, setAcademicYear] = useState('')
  const [semester, setSemester] = useState('')
  const [district, setDistrict] = useState('')

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true)
    setError(null)
    try {
      const current = await window.api.kbGetStatus()
      setStatus(current)
      if (!current.configured) {
        setOverview(null)
        return
      }
      if (current.error !== undefined) {
        setError(current.error)
        return
      }
      const res = await window.api.kbGetOverview(forceRefresh)
      if (!res.ok) {
        setError(res.error)
      } else {
        setOverview(res.value)
        setStatus((prev) => (prev === null ? prev : { ...prev, ready: true }))
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(false)
  }, [load, refreshNonce])

  useEffect(() => {
    if (saveNonce > 0) void load(false)
  }, [saveNonce, load])

  const chooseDir = async (): Promise<void> => {
    setError(null)
    const res = await window.api.kbChooseDir()
    if (!res.ok) {
      setError(res.error)
      return
    }
    if (res.value !== null) await load(false)
  }

  const openPaper = async (paper: KbPaperSummary): Promise<void> => {
    setOpeningId(paper.id)
    setError(null)
    try {
      const res = await window.api.kbPaperPath(paper.id)
      if (!res.ok) setError(res.error)
      else onOpenPaper(res.value)
    } finally {
      setOpeningId(null)
    }
  }

  const papers = overview?.papers ?? []
  const years = useMemo(
    () => [...new Set(papers.map((p) => String(p.academicYear)))].sort((a, b) => Number(b) - Number(a)),
    [papers]
  )
  const semesters = useMemo(
    () => [...new Set(papers.map((p) => p.semester))].filter(Boolean),
    [papers]
  )
  const districts = useMemo(
    () => [...new Set(papers.map((p) => p.district))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [papers]
  )
  const typeEntries = useMemo(() => {
    const map = overview?.paperTypes ?? {}
    const orderedIds = ['school', ...Object.keys(map).filter((k) => k !== 'school')]
    return orderedIds
      .filter((id) => papers.some((p) => p.type === id))
      .map((id) => [id, id === 'school' ? '学校试卷' : (map[id] ?? id)] as const)
  }, [overview?.paperTypes, papers])

  const q = query.trim().toLowerCase()
  const baseMatched = useMemo(
    () =>
      papers.filter((p) => {
        if (academicYear !== '' && String(p.academicYear) !== academicYear) return false
        if (semester !== '' && p.semester !== semester) return false
        if (district !== '' && p.district !== district) return false
        if (q !== '' && !`${p.title} ${p.district} ${p.grade}`.toLowerCase().includes(q)) return false
        return true
      }),
    [papers, academicYear, semester, district, q]
  )

  const filtered = useMemo(
    () =>
      baseMatched.filter((p) => {
        if (grade !== '' && p.grade !== grade) return false
        if (type !== '' && p.type !== type) return false
        if (type === 'school' && schoolStage !== '' && p.schoolStage !== schoolStage) return false
        return true
      }),
    [baseMatched, grade, type, schoolStage]
  )

  const hasFilters =
    grade !== '' || type !== '' || schoolStage !== '' || academicYear !== '' || semester !== '' || district !== '' || q !== ''

  const resetFilters = (): void => {
    setQuery('')
    setGrade('')
    setType('')
    setSchoolStage('')
    setAcademicYear('')
    setSemester('')
    setDistrict('')
  }

  if (status === null || (loading && overview === null)) {
    return (
      <div className="kb-empty">
        <Database size={32} strokeWidth={1.5} />
        <p>正在加载外置题库目录…</p>
      </div>
    )
  }

  if (!status.configured) {
    return (
      <div className="kb-empty">
        <Database size={36} strokeWidth={1.5} />
        <h2>挂载外置题库（DLC）</h2>
        <p>选择本地题库目录（例如 shanghai-physics-kb），即可在软件内按年级与分类浏览试卷，并直接在编辑器中修改题目。</p>
        {error !== null && <p className="field-error">{error}</p>}
        <div className="kb-empty-actions">
          <button type="button" className="primary" onClick={() => void chooseDir()}>
            <FolderOpen size={15} strokeWidth={1.75} />
            选择题库目录…
          </button>
          <button type="button" onClick={onOpenSettings}>
            前往设置
          </button>
        </div>
      </div>
    )
  }

  if (overview === null) {
    return (
      <div className="kb-empty">
        <Database size={36} strokeWidth={1.5} />
        <h2>题库暂未就绪</h2>
        <p className="field-error">{error ?? '无法读取题库目录'}</p>
        <div className="kb-empty-actions">
          <button type="button" className="primary" onClick={() => void load(false)}>
            <RefreshCw size={15} strokeWidth={1.75} />
            重新加载
          </button>
          <button type="button" onClick={() => void chooseDir()}>
            更换题库目录…
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="kb-browser">
      <div className="home-list-bar">
        <h1 className="home-view-title">
          <CollageText text="题库" />
        </h1>
        <button
          type="button"
          className="icon-button"
          title="同步题库索引"
          aria-label="同步题库索引"
          disabled={loading}
          onClick={() => void load(true)}
        >
          <RefreshCw size={16} strokeWidth={1.75} className={loading ? 'spin' : undefined} />
        </button>
        <button type="button" className="link" onClick={() => void chooseDir()}>
          更换目录
        </button>
        <input
          type="search"
          className="home-search"
          placeholder="搜索试卷名称、区县或年级"
          aria-label="搜索试卷名称、区县或年级"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error !== null && <p className="field-error">{error}</p>}

      <div className="kb-filter-bar">
        <div className="kb-filter-row">
          <div className="segmented" role="group" aria-label="年级">
            <button type="button" className={grade === '' ? 'is-active' : undefined} onClick={() => setGrade('')}>
              全部年级（{baseMatched.filter((p) => type === '' || p.type === type).length}）
            </button>
            {GRADES.map((g) => {
              const count = baseMatched.filter((p) => p.grade === g && (type === '' || p.type === type)).length
              return (
                <button
                  key={g}
                  type="button"
                  className={grade === g ? 'is-active' : undefined}
                  onClick={() => setGrade(g)}
                >
                  {g}（{count}）
                </button>
              )
            })}
          </div>

          <div className="kb-selects">
            <select
              aria-label="学年"
              className={academicYear !== '' ? 'is-active' : undefined}
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
            >
              <option value="">全部学年</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}-{Number(y) + 1} 学年
                </option>
              ))}
            </select>
            <select
              aria-label="学期"
              className={semester !== '' ? 'is-active' : undefined}
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
            >
              <option value="">全部学期</option>
              {semesters.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label="区县"
              className={district !== '' ? 'is-active' : undefined}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            >
              <option value="">全部区县</option>
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            {hasFilters && (
              <button type="button" className="link kb-reset" onClick={resetFilters}>
                <RotateCcw size={13} strokeWidth={1.75} />
                重置
              </button>
            )}
          </div>
        </div>

        <div className="kb-filter-row">
          <div className="kb-pills" role="group" aria-label="试卷分类">
            <button
              type="button"
              className={type === '' ? 'kb-pill is-active' : 'kb-pill'}
              onClick={() => {
                setType('')
                setSchoolStage('')
              }}
            >
              全部分类（{baseMatched.filter((p) => grade === '' || p.grade === grade).length}）
            </button>
            {typeEntries.map(([id, label]) => {
              const count = baseMatched.filter((p) => p.type === id && (grade === '' || p.grade === grade)).length
              return (
                <button
                  key={id}
                  type="button"
                  className={type === id ? 'kb-pill is-active' : 'kb-pill'}
                  onClick={() => {
                    setType(id)
                    if (id !== 'school') setSchoolStage('')
                  }}
                >
                  {label}（{count}）
                </button>
              )
            })}
          </div>

          {type === 'school' &&
            (() => {
              const schoolStagePool = baseMatched.filter(
                (p) => (grade === '' || p.grade === grade) && p.type === 'school'
              )
              return (
                <div className="kb-filter-row">
                  <div className="kb-pills" role="group" aria-label="学校试卷阶段">
                    <button
                      type="button"
                      className={schoolStage === '' ? 'kb-pill is-active' : 'kb-pill'}
                      onClick={() => setSchoolStage('')}
                    >
                      全部阶段（{schoolStagePool.length}）
                    </button>
                    {SCHOOL_STAGES.map((st) => {
                      const count = schoolStagePool.filter((p) => p.schoolStage === st).length
                      return (
                        <button
                          key={st}
                          type="button"
                          className={schoolStage === st ? 'kb-pill is-active' : 'kb-pill'}
                          onClick={() => setSchoolStage(st)}
                        >
                          {st}（{count}）
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })()}
        </div>
      </div>

      <div className="home-group-bar">
        <span>
          显示 {filtered.length} / {papers.length} 份试卷 · 共 {overview.total} 题
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="home-empty">没有符合当前条件的题库试卷。</p>
      ) : (
        <div className="kb-grid">
          {filtered.map((p) => {
            const typeLabel = p.type === 'school' ? '学校试卷' : (overview.paperTypes[p.type] ?? p.type)
            const busy = openingId === p.id
            return (
              <button
                key={p.id}
                type="button"
                className="kb-card"
                disabled={busy}
                onClick={() => void openPaper(p)}
                title={`点击在编辑器中打开“${p.title}”`}
              >
                <div className="kb-card-head">
                  <span className="kb-card-icon" aria-hidden="true">
                    {paperIcon(p.type)}
                  </span>
                  <div className="kb-card-tags">
                    {p.grade !== '' && <span className="kb-tag is-grade">{p.grade}</span>}
                    <span className="kb-tag">{typeLabel}</span>
                    {p.schoolStage !== undefined && p.schoolStage !== '' && <span className="kb-tag">{p.schoolStage}</span>}
                  </div>
                </div>
                <span className="kb-card-title">{p.title}</span>
                <span className="kb-card-meta">
                  {p.academicYear}-{p.academicYear + 1} 学年{p.semester}
                  {p.district !== '' ? ` · ${p.district}` : ''}
                </span>
                <span className="kb-card-foot">
                  <span>
                    共 {p.count} 题{p.composites > 0 ? ` · 含 ${p.composites} 道综合题` : ''}
                  </span>
                  <span className="kb-card-action">{busy ? '正在打开…' : '点击编辑'}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
