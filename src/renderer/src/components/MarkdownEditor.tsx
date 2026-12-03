import { Eye, Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Markdown } from './Markdown'

interface Props {
  value: string
  onSave(v: string): void
  placeholder?: string
  minRows?: number
  /** Belge düzenleyicisi gibi her zaman düzenleme modunda başlasın */
  startEditing?: boolean
}

/** Tıklayınca düzenlenen Markdown alanı. Ctrl+Enter / odaktan çıkma kaydeder, Esc iptal eder. */
export function MarkdownEditor({ value, onSave, placeholder = 'Açıklama ekle… (Markdown desteklenir)', minRows = 4, startEditing }: Props) {
  const [editing, setEditing] = useState(!!startEditing)
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!editing) setDraft(value)
  }, [value, editing])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [draft, editing])

  const commit = () => {
    if (draft !== value) onSave(draft)
    if (!startEditing) setEditing(false)
  }

  if (!editing)
    return (
      <div className="group relative">
        <div
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a,input')) return
            setEditing(true)
            requestAnimationFrame(() => ref.current?.focus())
          }}
          className="min-h-12 cursor-text rounded-md px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-900"
        >
          {value.trim() ? <Markdown>{value}</Markdown> : <span className="text-[13px] text-slate-400">{placeholder}</span>}
        </div>
        <Pencil size={13} className="pointer-events-none absolute right-2 top-2 text-slate-400 opacity-0 group-hover:opacity-100" />
      </div>
    )

  return (
    <div>
      <textarea
        ref={ref}
        autoFocus={!startEditing}
        value={draft}
        rows={minRows}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape' && !startEditing) {
            e.stopPropagation()
            setDraft(value)
            setEditing(false)
          } else if (e.key === 'Tab') {
            e.preventDefault()
            const el = e.currentTarget
            const s = el.selectionStart
            setDraft(draft.slice(0, s) + '  ' + draft.slice(el.selectionEnd))
            requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2))
          }
        }}
        className="w-full resize-none rounded-md border border-brand-400 bg-white px-2.5 py-2 font-mono text-[13px] leading-relaxed outline-none ring-2 ring-brand-500/20 dark:bg-slate-900"
      />
      {!startEditing && (
        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
          <Eye size={11} /> Markdown · Ctrl+Enter kaydet · Esc iptal
        </div>
      )}
    </div>
  )
}
