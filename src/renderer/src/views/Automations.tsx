import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Plus, Trash2, Zap, Pencil, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { AutomationCreateInput } from '../../../core/schemas'
import type { Automation, AutomationAction, AutomationTrigger, HierarchyWorkspace, User } from '../../../core/types'
import { btnGhost, btnPrimary, Dialog, fieldCls, inputCls } from '../components/ui/Dialog'
import { api, useAction, useAllStatuses, useUsers } from '../lib/api'
import { PRIORITIES } from '../lib/constants'
import { toast } from '../store'

type TriggerType = AutomationTrigger['type']
type ActionType = AutomationAction['type']

const TRIGGERS: { type: TriggerType; label: string }[] = [
  { type: 'status_changed', label: 'Durum değişince' },
  { type: 'task_created', label: 'Görev oluşturulunca' },
  { type: 'assignee_added', label: 'Birine atanınca' },
  { type: 'priority_changed', label: 'Öncelik değişince' },
  { type: 'due_date_changed', label: 'Bitiş tarihi değişince' },
  { type: 'task_moved', label: 'Başka listeye taşınınca' },
  { type: 'comment_added', label: 'Yorum eklenince' },
  { type: 'subtasks_done', label: 'Tüm alt görevler bitince' }
]
const ACTIONS: { type: ActionType; label: string }[] = [
  { type: 'set_status', label: 'Durumu değiştir' },
  { type: 'set_priority', label: 'Önceliği ayarla' },
  { type: 'add_assignee', label: 'Kişi ata' },
  { type: 'remove_assignee', label: 'Kişiyi çıkar' },
  { type: 'clear_assignees', label: 'Atananları temizle' },
  { type: 'add_tag', label: 'Etiket ekle' },
  { type: 'remove_tag', label: 'Etiketi kaldır' },
  { type: 'add_comment', label: 'Yorum yaz' },
  { type: 'move_to_list', label: 'Listeye taşı' },
  { type: 'set_due_in', label: 'Bitiş tarihini ayarla' },
  { type: 'create_subtask', label: 'Alt görev oluştur' }
]

const prioLabel = (p: number | null | undefined) => (p == null ? 'Önceliksiz' : (PRIORITIES.find((x) => x.value === p)?.label ?? String(p)))

interface Ctx {
  users: User[]
  lists: { id: string; name: string; spaceId: string }[]
  spaces: { id: string; name: string }[]
}

export function describeTrigger(t: AutomationTrigger, c: Ctx): string {
  switch (t.type) {
    case 'status_changed':
      return t.from && t.to ? `Durum "${t.from}" → "${t.to}" olunca` : t.to ? `Durum "${t.to}" olunca` : t.from ? `Durum "${t.from}" durumundan çıkınca` : 'Durum değişince'
    case 'assignee_added':
      return t.userId ? `${c.users.find((u) => u.id === t.userId)?.name ?? 'Kişi'} atanınca` : 'Birine atanınca'
    case 'priority_changed':
      return t.to !== undefined ? `Öncelik "${prioLabel(t.to)}" olunca` : 'Öncelik değişince'
    case 'task_moved':
      return t.listId ? `"${c.lists.find((l) => l.id === t.listId)?.name ?? 'liste'}" listesine taşınınca` : 'Başka listeye taşınınca'
    default:
      return TRIGGERS.find((x) => x.type === t.type)?.label ?? t.type
  }
}

export function describeAction(a: AutomationAction, c: Ctx): string {
  switch (a.type) {
    case 'set_status':
      return `durumu "${a.status}" yap`
    case 'set_priority':
      return `önceliği "${prioLabel(a.priority)}" yap`
    case 'add_assignee':
      return `${c.users.find((u) => u.id === a.userId)?.name ?? 'kişi'} ata`
    case 'remove_assignee':
      return `${c.users.find((u) => u.id === a.userId)?.name ?? 'kişi'} çıkar`
    case 'clear_assignees':
      return 'atananları temizle'
    case 'add_tag':
      return `#${a.tag} ekle`
    case 'remove_tag':
      return `#${a.tag} kaldır`
    case 'add_comment':
      return `yorum yaz: "${a.text.length > 40 ? a.text.slice(0, 40) + '…' : a.text}"`
    case 'move_to_list':
      return `"${c.lists.find((l) => l.id === a.listId)?.name ?? 'liste'}" listesine taşı`
    case 'set_due_in':
      return a.days === 0 ? 'bitişi bugün yap' : `bitişi ${a.days} gün sonraya ayarla`
    case 'create_subtask':
      return `"${a.title}" alt görevini ekle`
  }
}

const defaultAction = (type: ActionType, c: Ctx): AutomationAction => {
  const me = c.users.find((u) => u.isMe)?.id ?? c.users[0]?.id ?? ''
  switch (type) {
    case 'set_status':
      return { type, status: 'Tamamlandı' }
    case 'set_priority':
      return { type, priority: 2 }
    case 'add_assignee':
    case 'remove_assignee':
      return { type, userId: me }
    case 'clear_assignees':
      return { type }
    case 'add_tag':
    case 'remove_tag':
      return { type, tag: 'etiket' }
    case 'add_comment':
      return { type, text: '' }
    case 'move_to_list':
      return { type, listId: c.lists[0]?.id ?? '' }
    case 'set_due_in':
      return { type, days: 1 }
    case 'create_subtask':
      return { type, title: '' }
  }
}

const defaultTrigger = (type: TriggerType): AutomationTrigger => ({ type }) as AutomationTrigger

function useCtx(tree: HierarchyWorkspace[]): Ctx {
  const { data: users = [] } = useUsers()
  return useMemo(() => {
    const spaces = tree.flatMap((w) => w.spaces)
    const lists = spaces.flatMap((s) => [...s.lists, ...s.folders.flatMap((f) => f.lists)].map((l) => ({ id: l.id, name: l.name, spaceId: s.id })))
    return { users, spaces: spaces.map((s) => ({ id: s.id, name: s.name })), lists }
  }, [tree, users])
}

/** Hazır tarifler: ClickUp'ta en sık kullanılan otomasyonlar */
function recipes(c: Ctx): AutomationCreateInput[] {
  const me = c.users.find((u) => u.isMe)
  const agent = c.users.find((u) => u.isAgent)
  return [
    { name: 'Alt görevler bitince üst görevi tamamla', trigger: { type: 'subtasks_done' }, actions: [{ type: 'set_status', status: 'Tamamlandı' }] },
    ...(me ? [{ name: 'İncelemeye gelince bana ata', trigger: { type: 'status_changed', to: 'İncelemede' }, actions: [{ type: 'add_assignee', userId: me.id }] } as AutomationCreateInput] : []),
    ...(agent
      ? [
          {
            name: 'Claude Code bitirince sorumluya bildir',
            trigger: { type: 'status_changed', to: 'İncelemede' },
            conditions: { assigneeId: agent.id },
            actions: [{ type: 'add_comment', text: 'Claude Code işi tamamladı; inceleme bekliyor.' }]
          } as AutomationCreateInput
        ]
      : []),
    { name: 'Acil görevin bitişini yarına ayarla', trigger: { type: 'priority_changed', to: 1 }, actions: [{ type: 'set_due_in', days: 1 }] }
  ]
}

export function AutomationsSection({ tree }: { tree: HierarchyWorkspace[] }) {
  const run = useAction()
  const ctx = useCtx(tree)
  const { data: rules = [] } = useQuery({ queryKey: ['automations'], queryFn: () => api.automations.list() })
  const [editing, setEditing] = useState<Automation | 'new' | AutomationCreateInput | null>(null)

  const scopeLabel = (r: Automation) =>
    r.listId ? `Liste: ${ctx.lists.find((l) => l.id === r.listId)?.name ?? '?'}` : r.spaceId ? `Alan: ${ctx.spaces.find((s) => s.id === r.spaceId)?.name ?? '?'}` : 'Her yerde'

  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <h2 className="text-lg font-semibold">Otomasyonlar</h2>
        <button onClick={() => setEditing('new')} className={`${btnPrimary} ml-auto flex items-center gap-1`}>
          <Plus size={14} /> Yeni otomasyon
        </button>
      </div>
      <p className="mb-5 text-[13px] text-slate-500">
        “Bu olduğunda → şunu yap” kuralları. Uygulamadan, Claude (MCP) ve CLI’dan yapılan tüm değişikliklerde çalışır; etkinlik geçmişinde “Otomasyon” olarak görünür.
      </p>

      <div className="space-y-2">
        {rules.map((r) => (
          <div key={r.id} className={`rounded-xl border border-slate-200 p-3 dark:border-slate-800 ${r.enabled ? '' : 'opacity-60'}`}>
            <div className="flex items-center gap-2">
              <Zap size={15} className={r.enabled ? 'text-amber-500' : 'text-slate-400'} />
              <span className="font-medium">{r.name}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800">{scopeLabel(r)}</span>
              <div className="ml-auto flex items-center gap-1">
                <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-slate-500">
                  <input type="checkbox" checked={r.enabled} onChange={(e) => void run(() => api.automations.update(r.id, { enabled: e.target.checked }))} />
                  Açık
                </label>
                <button onClick={() => setEditing(r)} className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" title="Düzenle">
                  <Pencil size={14} />
                </button>
                <button onClick={() => void run(() => api.automations.remove(r.id))} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40" title="Sil">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            <div className="mt-1.5 text-[13px] text-slate-600 dark:text-slate-300">
              <b>{describeTrigger(r.trigger, ctx)}</b>
              {r.conditions.priority !== undefined && ` · öncelik ${prioLabel(r.conditions.priority)} ise`}
              {r.conditions.tag && ` · #${r.conditions.tag} etiketliyse`}
              {r.conditions.assigneeId && ` · ${ctx.users.find((u) => u.id === r.conditions.assigneeId)?.name ?? 'kişi'} atanmışsa`}
              {r.conditions.taskType === 'milestone' && ' · kilometre taşıysa'}
              {' → '}
              {r.actions.map((a) => describeAction(a, ctx)).join(', ')}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              {r.runCount ? `${r.runCount} kez çalıştı` : 'Henüz çalışmadı'}
              {r.lastError && (
                <span className="ml-2 inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                  <AlertTriangle size={11} /> Son hata: {r.lastError}
                </span>
              )}
            </div>
          </div>
        ))}
        {!rules.length && <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-[13px] text-slate-400 dark:border-slate-700">Henüz otomasyon yok.</div>}
      </div>

      <h3 className="mt-8 mb-2 text-[13px] font-semibold">Hazır tarifler</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {recipes(ctx).map((r) => (
          <button key={r.name} onClick={() => setEditing(r)} className="rounded-lg border border-slate-200 p-3 text-left text-[13px] hover:border-brand-400 dark:border-slate-700">
            <div className="flex items-center gap-1.5 font-medium">
              <Zap size={13} className="text-amber-500" /> {r.name}
            </div>
            <div className="mt-0.5 text-[12px] text-slate-500">
              {describeTrigger(r.trigger as AutomationTrigger, ctx)} → {(r.actions as AutomationAction[]).map((a) => describeAction(a, ctx)).join(', ')}
            </div>
          </button>
        ))}
      </div>

      {editing && <AutomationEditor initial={editing === 'new' ? null : editing} ctx={ctx} onClose={() => setEditing(null)} />}
    </div>
  )
}

function AutomationEditor({ initial, ctx, onClose }: { initial: Automation | AutomationCreateInput | null; ctx: Ctx; onClose(): void }) {
  const run = useAction()
  const { data: statuses = [] } = useAllStatuses()
  const existing = initial && 'id' in initial ? initial : null
  const [name, setName] = useState(initial?.name ?? '')
  const [scope, setScope] = useState<string>(initial?.listId ? `list:${initial.listId}` : initial?.spaceId ? `space:${initial.spaceId}` : 'all')
  const [trigger, setTrigger] = useState<AutomationTrigger>((initial?.trigger as AutomationTrigger) ?? { type: 'status_changed' })
  const [conditions, setConditions] = useState<NonNullable<AutomationCreateInput['conditions']>>(initial?.conditions ?? {})
  const [actions, setActions] = useState<AutomationAction[]>((initial?.actions as AutomationAction[]) ?? [defaultAction('set_status', ctx)])

  const scopeListIds = scope.startsWith('list:')
    ? [scope.slice(5)]
    : scope.startsWith('space:')
      ? ctx.lists.filter((l) => l.spaceId === scope.slice(6)).map((l) => l.id)
      : ctx.lists.map((l) => l.id)
  const statusNames = [...new Set(statuses.filter((s) => scopeListIds.includes(s.listId)).map((s) => s.name))]

  const save = async () => {
    const finalName = name.trim() || `${describeTrigger(trigger, ctx)} → ${actions.map((a) => describeAction(a, ctx)).join(', ')}`.slice(0, 200)
    const clean = Object.fromEntries(Object.entries(conditions).filter(([, v]) => v !== undefined && v !== ''))
    const input: AutomationCreateInput = {
      name: finalName,
      listId: scope.startsWith('list:') ? scope.slice(5) : null,
      spaceId: scope.startsWith('space:') ? scope.slice(6) : null,
      trigger,
      conditions: clean,
      actions
    }
    const r = await run(() => (existing ? api.automations.update(existing.id, input) : api.automations.create(input)))
    if (r) {
      toast(existing ? 'Otomasyon güncellendi' : 'Otomasyon oluşturuldu')
      onClose()
    }
  }

  const userSelect = (value: string | undefined, onChange: (v: string | undefined) => void, any?: string) => (
    <select className={inputCls} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      {any && <option value="">{any}</option>}
      {ctx.users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </select>
  )
  const statusInput = (value: string | undefined, onChange: (v: string | undefined) => void, placeholder: string) => (
    <>
      <input className={inputCls} list="auto-status-names" value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
    </>
  )
  const prioSelect = (value: number | null | undefined, onChange: (v: number | null | undefined) => void, any?: string) => (
    <select className={inputCls} value={value === undefined ? '' : value === null ? 'none' : String(value)} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'none' ? null : Number(e.target.value))}>
      {any && <option value="">{any}</option>}
      {PRIORITIES.map((p) => (
        <option key={p.value} value={p.value}>
          {p.label}
        </option>
      ))}
      <option value="none">Önceliksiz</option>
    </select>
  )

  const setAction = (i: number, a: AutomationAction) => setActions((xs) => xs.map((x, j) => (j === i ? a : x)))
  const label = 'mb-1 block text-[12px] font-medium text-slate-500'

  return (
    <Dialog
      title={existing ? 'Otomasyonu düzenle' : 'Yeni otomasyon'}
      icon={<Zap size={17} />}
      onClose={onClose}
      width={620}
      footer={
        <>
          <button className={btnGhost} onClick={onClose}>
            Vazgeç
          </button>
          <button className={btnPrimary} onClick={() => void save()} disabled={!actions.length}>
            Kaydet
          </button>
        </>
      }
    >
      <datalist id="auto-status-names">
        {statusNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className={label}>Ad (isteğe bağlı)</span>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Otomatik adlandırılır" />
        </label>
        <label>
          <span className={label}>Nerede çalışsın?</span>
          <select className={inputCls} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">Her yerde</option>
            {ctx.spaces.map((s) => (
              <optgroup key={s.id} label={s.name}>
                <option value={`space:${s.id}`}>Tüm “{s.name}” Alanı</option>
                {ctx.lists
                  .filter((l) => l.spaceId === s.id)
                  .map((l) => (
                    <option key={l.id} value={`list:${l.id}`}>
                      Liste: {l.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <span className={label}>NE ZAMAN</span>
        <select className={inputCls} value={trigger.type} onChange={(e) => setTrigger(defaultTrigger(e.target.value as TriggerType))}>
          {TRIGGERS.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </select>
        {trigger.type === 'status_changed' && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {statusInput(trigger.from, (v) => setTrigger({ ...trigger, from: v }), 'Eski durum (herhangi)')}
            {statusInput(trigger.to, (v) => setTrigger({ ...trigger, to: v }), 'Yeni durum (herhangi)')}
          </div>
        )}
        {trigger.type === 'assignee_added' && <div className="mt-2">{userSelect(trigger.userId, (v) => setTrigger({ ...trigger, userId: v }), 'Herhangi biri')}</div>}
        {trigger.type === 'priority_changed' && <div className="mt-2">{prioSelect(trigger.to, (v) => setTrigger({ ...trigger, to: v as 1 | null | undefined }), 'Herhangi bir öncelik')}</div>}
        {trigger.type === 'task_moved' && (
          <select className={`${inputCls} mt-2`} value={trigger.listId ?? ''} onChange={(e) => setTrigger({ ...trigger, listId: e.target.value || undefined })}>
            <option value="">Herhangi bir liste</option>
            {ctx.lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
        {trigger.type === 'subtasks_done' && <p className="mt-2 text-[12px] text-slate-500">Eylemler alt görevlere değil, üst göreve uygulanır.</p>}

        <span className={`${label} mt-3`}>KOŞULLAR (isteğe bağlı)</span>
        <div className="grid grid-cols-2 gap-2">
          {prioSelect(conditions.priority, (v) => setConditions({ ...conditions, priority: (v ?? undefined) as 1 | undefined }), 'Öncelik fark etmez')}
          {userSelect(conditions.assigneeId, (v) => setConditions({ ...conditions, assigneeId: v }), 'Atanan fark etmez')}
          <input className={inputCls} value={conditions.tag ?? ''} onChange={(e) => setConditions({ ...conditions, tag: e.target.value || undefined })} placeholder="Etiket (fark etmez)" />
          <select className={inputCls} value={conditions.taskType ?? ''} onChange={(e) => setConditions({ ...conditions, taskType: (e.target.value || undefined) as 'milestone' | undefined })}>
            <option value="">Tip fark etmez</option>
            <option value="task">Yalnız görevler</option>
            <option value="milestone">Yalnız kilometre taşları</option>
          </select>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <span className={label}>ŞUNU YAP</span>
        <div className="space-y-2">
          {actions.map((a, i) => (
            <div key={i} className="flex items-start gap-2">
              <select className={`${fieldCls} w-48 shrink-0`} value={a.type} onChange={(e) => setAction(i, defaultAction(e.target.value as ActionType, ctx))}>
                {ACTIONS.map((x) => (
                  <option key={x.type} value={x.type}>
                    {x.label}
                  </option>
                ))}
              </select>
              <div className="flex-1">
                {a.type === 'set_status' && statusInput(a.status, (v) => setAction(i, { ...a, status: v ?? '' }), 'Durum adı')}
                {a.type === 'set_priority' && prioSelect(a.priority, (v) => setAction(i, { ...a, priority: (v ?? null) as 1 | null }))}
                {(a.type === 'add_assignee' || a.type === 'remove_assignee') && userSelect(a.userId, (v) => setAction(i, { ...a, userId: v ?? '' }))}
                {(a.type === 'add_tag' || a.type === 'remove_tag') && <input className={inputCls} value={a.tag} onChange={(e) => setAction(i, { ...a, tag: e.target.value })} />}
                {a.type === 'add_comment' && <textarea className={inputCls} rows={2} value={a.text} onChange={(e) => setAction(i, { ...a, text: e.target.value })} placeholder="Yorum metni" />}
                {a.type === 'create_subtask' && <input className={inputCls} value={a.title} onChange={(e) => setAction(i, { ...a, title: e.target.value })} placeholder="Alt görev başlığı" />}
                {a.type === 'move_to_list' && (
                  <select className={inputCls} value={a.listId} onChange={(e) => setAction(i, { ...a, listId: e.target.value })}>
                    {ctx.lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
                {a.type === 'set_due_in' && (
                  <div className="flex items-center gap-2 text-[13px]">
                    Bugünden
                    <input type="number" min={0} className={`${fieldCls} w-20`} value={a.days} onChange={(e) => setAction(i, { ...a, days: Math.max(0, Number(e.target.value) || 0) })} />
                    gün sonra
                  </div>
                )}
              </div>
              <button onClick={() => setActions((xs) => xs.filter((_, j) => j !== i))} disabled={actions.length === 1} className="rounded p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800">
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
        {actions.length < 10 && (
          <button onClick={() => setActions((xs) => [...xs, defaultAction('add_comment', ctx)])} className="mt-2 flex items-center gap-1 text-[12px] text-brand-700 hover:underline dark:text-brand-300">
            <Plus size={13} /> Eylem ekle
          </button>
        )}
      </div>
    </Dialog>
  )
}
