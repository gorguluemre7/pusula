import { createCtx } from './context'
import { openDatabase, type DB } from './db/connection'
import { dbPath } from './paths'
import {
  createFolderRepo,
  createHierarchyRepo,
  createListRepo,
  createSpaceRepo,
  createStatusRepo,
  createWorkspaceRepo
} from './repos/hierarchy'
import {
  createActivityRepo,
  createChecklistRepo,
  createCommentRepo,
  createDependencyRepo,
  createSettingsRepo,
  createTagRepo,
  createTrashRepo,
  createUserRepo
} from './repos/misc'
import { createTaskRepo } from './repos/tasks'
import { createAgentRepo } from './repos/agent'
import { createAttachmentRepo } from './repos/attachments'
import { createDocRepo } from './repos/docs'
import { createFieldRepo } from './repos/fields'
import { createReminderRepo } from './repos/reminders'
import { createTemplateRepo } from './repos/templates'
import { createTimeRepo } from './repos/time'
import { createImporter } from './repos/importer'
import { createTransferRepo } from './repos/transfer'
import { createAutomationRepo, startAutomationEngine } from './repos/automations'
import { createReportRepo } from './repos/reports'
import { createSprintRepo } from './repos/sprints'
import type { Source } from './schemas'

export function createCore(db: DB, source: Source = 'app') {
  const ctx = createCtx(db, source)
  const tasks = createTaskRepo(ctx)
  const comments = createCommentRepo(ctx)
  startAutomationEngine(ctx, { tasks, comments })
  return {
    workspaces: createWorkspaceRepo(ctx),
    spaces: createSpaceRepo(ctx),
    folders: createFolderRepo(ctx),
    lists: createListRepo(ctx),
    statuses: createStatusRepo(ctx),
    hierarchy: createHierarchyRepo(ctx),
    tasks,
    users: createUserRepo(ctx),
    tags: createTagRepo(ctx),
    checklist: createChecklistRepo(ctx),
    comments,
    dependencies: createDependencyRepo(ctx),
    activity: createActivityRepo(ctx),
    settings: createSettingsRepo(ctx),
    trash: createTrashRepo(ctx),
    docs: createDocRepo(ctx),
    agent: createAgentRepo(ctx),
    time: createTimeRepo(ctx),
    fields: createFieldRepo(ctx),
    attachments: createAttachmentRepo(ctx),
    reminders: createReminderRepo(ctx),
    templates: createTemplateRepo(ctx),
    importer: createImporter(ctx),
    transfer: createTransferRepo(ctx),
    automations: createAutomationRepo(ctx),
    reports: createReportRepo(ctx),
    sprints: createSprintRepo(ctx, { tasks })
  }
}

export type Core = ReturnType<typeof createCore>

/** İlk açılışta varsayılan kullanıcı, çalışma alanı, Alan ve liste oluşturur. */
export function seedIfEmpty(core: Core): void {
  if (!core.users.me()) core.users.create({ name: 'Ben' }, { isMe: true })
  core.agent.ensureAgentUser()
  if (core.workspaces.list().length === 0) {
    const ws = core.workspaces.create({ name: 'Çalışma Alanım' })
    const space = core.spaces.create({ workspaceId: ws.id, name: 'Genel', color: '#0d9488' })
    core.lists.create({ spaceId: space.id, name: 'Görevler' })
  }
}

/** Veritabanını açar, migration ve ilk verileri uygular. Uygulama, MCP ve CLI ortak kullanır. */
export function openCore(source: Source, file: string = dbPath()): { db: DB; core: Core } {
  const db = openDatabase(file)
  const core = createCore(db, source)
  // IMMEDIATE: uygulama ve MCP aynı anda ilk kez açılırsa çift kayıt oluşmasın
  db.transaction(() => seedIfEmpty(core)).immediate()
  return { db, core }
}

export type { DB }
