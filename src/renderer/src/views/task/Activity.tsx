import { useQuery } from '@tanstack/react-query'
import { Bot, MessageSquare, Pencil, Send, Terminal, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Comment, TaskDetail, User } from '../../../../core/types'
import { Markdown } from '../../components/Markdown'
import { Avatar } from '../../components/ui/Avatar'
import { api, useAction } from '../../lib/api'
import { actorName, describeActivity, relativeTime, SOURCE_LABEL } from '../../lib/activity'

type Tab = 'all' | 'comments' | 'activity'

function SourceBadge({ source }: { source: string }) {
  if (source === 'app') return null
  return (
    <span className="inline-flex items-center gap-0.5 rounded bg-orange-50 px-1 text-[10px] font-semibold uppercase tracking-wide text-orange-700 dark:bg-orange-950/50 dark:text-orange-300">
      {source === 'mcp' ? <Bot size={10} /> : <Terminal size={10} />}
      {SOURCE_LABEL[source]}
    </span>
  )
}

function CommentItem({ c, users }: { c: Comment; users: User[] }) {
  const run = useAction()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(c.body)
  const user = users.find((u) => u.id === c.userId)
  const author = user ?? { name: c.source === 'mcp' ? 'Claude' : 'Biri', color: '#d97706' }
  return (
    <div className="group flex gap-2.5">
      <Avatar user={author} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[12px]">
          <span className="font-semibold text-slate-800 dark:text-slate-200">{author.name}</span>
          <SourceBadge source={c.source} />
          <span className="text-slate-400" title={new Date(c.createdAt).toLocaleString('tr-TR')}>
            {relativeTime(c.createdAt)}
          </span>
          {c.updatedAt !== c.createdAt && <span className="text-slate-400">(düzenlendi)</span>}
          <span className="ml-auto flex gap-1 opacity-0 group-hover:opacity-100">
            <button onClick={() => setEditing(true)} className="text-slate-400 hover:text-slate-700" aria-label="Düzenle">
              <Pencil size={12} />
            </button>
            <button onClick={() => run(() => api.comments.remove(c.id))} className="text-slate-400 hover:text-red-600" aria-label="Sil">
              <Trash2 size={12} />
            </button>
          </span>
        </div>
        {editing ? (
          <div className="mt-1">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="w-full rounded-md border border-brand-400 bg-transparent px-2 py-1.5 text-[13px] outline-none" />
            <div className="mt-1 flex gap-1">
              <button
                onClick={async () => {
                  await run(() => api.comments.update(c.id, text))
                  setEditing(false)
                }}
                className="rounded-md bg-brand-600 px-2.5 py-1 text-[12px] text-white"
              >
                Kaydet
              </button>
              <button onClick={() => (setEditing(false), setText(c.body))} className="rounded-md px-2.5 py-1 text-[12px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                İptal
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-0.5 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900">
            <Markdown>{c.body}</Markdown>
          </div>
        )}
      </div>
    </div>
  )
}

export function ActivityFeed({ task, users }: { task: TaskDetail; users: User[] }) {
  const run = useAction()
  const [tab, setTab] = useState<Tab>('all')
  const [draft, setDraft] = useState('')
  const { data: activity = [] } = useQuery({ queryKey: ['activity', task.id], queryFn: () => api.activity.list(task.id, 300) })

  type Item = { kind: 'comment'; at: string; c: Comment } | { kind: 'act'; at: string; a: (typeof activity)[number] }
  const items: Item[] = [
    ...(tab !== 'activity' ? task.comments.map((c) => ({ kind: 'comment' as const, at: c.createdAt, c })) : []),
    ...(tab !== 'comments' ? activity.filter((a) => a.entityType !== 'comment').map((a) => ({ kind: 'act' as const, at: a.createdAt, a })) : [])
  ].sort((x, y) => x.at.localeCompare(y.at))

  const send = async () => {
    if (!draft.trim()) return
    await run(() => api.comments.add({ taskId: task.id, body: draft }))
    setDraft('')
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <MessageSquare size={14} className="text-slate-400" />
        {(
          [
            ['all', 'Tümü'],
            ['comments', `Yorumlar${task.comments.length ? ` (${task.comments.length})` : ''}`],
            ['activity', 'Aktivite']
          ] as [Tab, string][]
        ).map(([t, l]) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-md px-2 py-1 text-[12px] ${tab === t ? 'bg-slate-200/70 font-medium dark:bg-slate-800' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {items.map((it) =>
          it.kind === 'comment' ? (
            <CommentItem key={`c${it.c.id}`} c={it.c} users={users} />
          ) : (
            <div key={`a${it.a.id}`} className="flex items-start gap-2 pl-1 text-[12px] text-slate-500">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-slate-300 dark:bg-slate-600" />
              <div className="min-w-0 flex-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">{actorName(it.a, users)}</span> {describeActivity(it.a)} <SourceBadge source={it.a.source} />
                <span className="ml-1 text-slate-400" title={new Date(it.a.createdAt).toLocaleString('tr-TR')}>
                  · {relativeTime(it.a.createdAt)}
                </span>
              </div>
            </div>
          )
        )}
        {!items.length && <div className="py-6 text-center text-[13px] text-slate-400">Henüz bir şey yok</div>}
      </div>
      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="rounded-lg border border-slate-200 focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-slate-700">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                void send()
              }
            }}
            rows={2}
            placeholder="Yorum yaz… (Markdown, Ctrl+Enter gönderir)"
            className="block w-full resize-none bg-transparent px-3 py-2 text-[13px] outline-none"
          />
          <div className="flex justify-end px-2 pb-1.5">
            <button onClick={send} disabled={!draft.trim()} className="flex items-center gap-1 rounded-md bg-brand-600 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-brand-700 disabled:opacity-40">
              <Send size={12} /> Gönder
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
