import { useEffect, useRef, useState } from 'react'

/** Enter ile kaydeder, Esc veya boş bırakıp odaktan çıkınca iptal eder */
export function InlineInput({
  initial = '',
  placeholder,
  onSubmit,
  onCancel,
  className = '',
  keepOpen = false
}: {
  initial?: string
  placeholder?: string
  onSubmit(value: string): void
  onCancel(): void
  className?: string
  /** Kaydettikten sonra temizleyip açık kal (hızlı ekleme) */
  keepOpen?: boolean
}) {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const submit = () => {
    const v = value.trim()
    if (!v) return onCancel()
    onSubmit(v)
    if (keepOpen) setValue('')
  }
  return (
    <input
      ref={ref}
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          submit()
        } else if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
      onBlur={() => (value.trim() && value.trim() !== initial && !keepOpen ? submit() : onCancel())}
      className={`w-full rounded-md border border-brand-400 bg-white px-2 py-1 text-[13px] outline-none ring-2 ring-brand-500/20 dark:bg-slate-900 ${className}`}
    />
  )
}
