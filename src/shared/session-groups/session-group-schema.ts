import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type {
  SessionGroup,
  SessionGroupMember,
  SessionGroupOperation,
  SessionGroupsState
} from './session-group-types'

const Id = lazyZodSchema(() => z.string().min(1).max(200))
const Time = lazyZodSchema(() => z.number().nonnegative())

// Only what the view and resume read is checked; the rest is history's own shape.
const Snapshot = lazyZodSchema(() =>
  z.looseObject({
    id: z.string().min(1),
    executionHostId: z.string().min(1),
    agent: z.string().min(1),
    sessionId: z.string(),
    title: z.string(),
    cwd: z.string().nullable(),
    filePath: z.string(),
    modifiedAt: z.string(),
    messageCount: z.number(),
    previewMessages: z.array(z.unknown())
  })
)

const Placement = lazyZodSchema(() =>
  z.object({
    id: Id,
    agent: z.string().min(1).max(100),
    sessionId: z.string().min(1).max(1000).optional(),
    chatId: z.string().min(1).max(1000).optional(),
    alias: z.string().max(1000).optional(),
    workspaceId: z.string().min(1).optional(),
    launchTabId: z.string().min(1).optional(),
    snapshot: Snapshot.optional()
  })
)

const GroupSchema = lazyZodSchema(() =>
  z.object({
    id: Id,
    repoId: Id,
    parentId: Id.nullable(),
    name: z.string().min(1),
    createdAt: Time,
    completedAt: Time.optional(),
    archivedAt: Time.optional()
  })
)

const MemberSchema = lazyZodSchema(() =>
  Placement.extend({
    groupId: Id.nullable(),
    completedAt: Time.optional(),
    placedAt: Time,
    aliasOver: z.string().optional(),
    aliasPassed: z.literal(true).optional(),
    missing: z.literal(true).optional()
  })
)

const OperationSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('create-group'),
      group: z.object({ id: Id, repoId: Id, parentId: Id.nullable(), name: z.string() })
    }),
    z.object({ type: z.literal('rename-group'), groupId: Id, name: z.string() }),
    z.object({ type: z.literal('move-subgroup'), groupId: Id, parentId: Id }),
    z.object({ type: z.literal('complete-subgroup'), groupId: Id, completed: z.boolean() }),
    z.object({ type: z.literal('archive-iteration'), groupId: Id, archived: z.boolean() }),
    z.object({ type: z.literal('dissolve-group'), groupId: Id }),
    z.object({ type: z.literal('place'), groupId: Id.nullable(), sessions: z.array(Placement) }),
    z.object({
      type: z.literal('rename-session'),
      session: Placement,
      alias: z.string(),
      over: z.string().optional()
    }),
    z.object({ type: z.literal('complete-session'), memberId: Id, completed: z.boolean() }),
    z.object({ type: z.literal('learn'), sessions: z.array(Placement) }),
    z.object({ type: z.literal('mark-missing'), memberIds: z.array(Id), missing: z.boolean() })
  ])
)

export function parseSessionGroupOperation(raw: unknown): SessionGroupOperation {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: snapshots stay history's own shape, checked above for the fields read here.
  return OperationSchema.parse(raw) as SessionGroupOperation
}

/** Null when the document isn't one this build wrote. A damaged entry is dropped, not the rest. */
export function parseSessionGroupsDocument(raw: unknown): SessionGroupsState | null {
  const document = z
    .object({ version: z.literal(1), groups: z.array(z.unknown()), members: z.array(z.unknown()) })
    .safeParse(raw)
  if (!document.success) {
    return null
  }
  const parsedGroups = document.data.groups.flatMap((entry): SessionGroup[] => {
    const group = GroupSchema.safeParse(entry)
    return group.success ? [group.data] : []
  })
  const iterations = new Set(parsedGroups.flatMap(({ id, parentId }) => (parentId ? [] : [id])))
  const groups = parsedGroups.filter(({ parentId }) => !parentId || iterations.has(parentId))
  const groupIds = new Set(groups.map(({ id }) => id))
  const members = document.data.members.flatMap((entry): SessionGroupMember[] => {
    const member = MemberSchema.safeParse(entry)
    if (!member.success) {
      return []
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: as in parseSessionGroupOperation.
    const kept = member.data as SessionGroupMember
    return kept.groupId === null || groupIds.has(kept.groupId)
      ? [kept]
      : [{ ...kept, groupId: null }]
  })
  return { groups, members }
}
