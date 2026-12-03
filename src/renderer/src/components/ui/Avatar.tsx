import type { User } from '../../../../core/types'

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase('tr'))
    .join('')

export function Avatar({ user, size = 22 }: { user: Pick<User, 'name' | 'color'>; size?: number }) {
  return (
    <span
      title={user.name}
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white ring-2 ring-white dark:ring-slate-950"
      style={{ width: size, height: size, background: user.color, fontSize: size * 0.42 }}
    >
      {initials(user.name)}
    </span>
  )
}

export function AvatarStack({ users, max = 3, size = 22 }: { users: User[]; max?: number; size?: number }) {
  const shown = users.slice(0, max)
  return (
    <span className="flex -space-x-1.5">
      {shown.map((u) => (
        <Avatar key={u.id} user={u} size={size} />
      ))}
      {users.length > max && (
        <span
          className="inline-grid place-items-center rounded-full bg-slate-200 font-medium text-slate-600 ring-2 ring-white dark:bg-slate-700 dark:text-slate-300 dark:ring-slate-950"
          style={{ width: size, height: size, fontSize: size * 0.4 }}
        >
          +{users.length - max}
        </span>
      )}
    </span>
  )
}
