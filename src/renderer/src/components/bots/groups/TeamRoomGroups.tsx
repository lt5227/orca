import { useState } from 'react'
import {
  Archive,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  MessageSquare,
  Plus,
  Users
} from 'lucide-react'
import type { BotGroup, BotRoomGroup } from '#shared/bots/groups/bot-group'
import { SessionGroupNameDialog } from '@/components/session-groups/SessionGroupNameDialog'
import { Button } from '@/components/ui/button'
import { Collapse } from '@/components/ui/collapse'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { cn } from '@/lib/class-names'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { FolderActions, RoomActions } from './TeamRoomActions'
import { teamRoomTree, type RoomSection, type TeamRoom } from './team-room-tree'
import { useTeamRoomActions } from './use-team-room-actions'

const ROOM_DRAG = 'application/x-orca-team-room'

export function TeamRoomGroups({ group }: { group: BotGroup }): React.JSX.Element {
  const t = useTranslate()
  const offline = useBotHostOffline(group.hostId)
  const current = useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      'activeWorktreeId',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    (state) => {
      const tab = selectFrontTab(state)
      return tab?.contentType === 'room' ? tab.entityId : null
    }
  )
  const tree = teamRoomTree(group)
  const [collapsed, setCollapsed] = useState(() => new Set(['archive']))
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  function toggle(id: string): void {
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }
  const actions = useTeamRoomActions(group, (folder) => {
    setCollapsed((previous) => {
      const next = new Set(previous)
      next.delete('all')
      if (folder) {
        next.delete(folder.id)
      }
      if (folder?.parentId) {
        next.delete(folder.parentId)
      }
      return next
    })
  })
  const add = t('sessionGroups.newIteration', 'New Group')

  function roomRow(room: TeamRoom, folder?: BotRoomGroup): React.JSX.Element {
    const active = current === room.id
    const Icon = room.original ? Users : MessageSquare
    return (
      <div
        key={room.id}
        data-current={active}
        className={cn(
          'group/row flex items-center rounded-md hover:bg-accent',
          active && 'bg-accent'
        )}
      >
        <Button
          variant="ghost"
          size="xs"
          aria-current={active ? 'page' : undefined}
          title={room.label}
          className="h-7 min-w-0 flex-1 justify-start gap-2 px-2 font-normal"
          onClick={() => void actions.open(room)}
          draggable={!offline}
          onDragStart={(event) => {
            event.stopPropagation()
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData(ROOM_DRAG, room.id)
            setDragging(room.id)
          }}
          onDragEnd={() => {
            setDragging(null)
            setOver(null)
          }}
        >
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{room.label}</span>
        </Button>
        <RoomActions
          room={room}
          folder={folder}
          targets={tree.active}
          onMove={(id) => void actions.move(room.id, id)}
          onRename={() => actions.renameRoom(room)}
        />
      </div>
    )
  }

  function sectionRow(
    { folder, rooms, children }: RoomSection,
    archived: boolean
  ): React.JSX.Element {
    const expanded = !collapsed.has(folder.id)
    const Icon = expanded ? FolderOpen : Folder
    const count = rooms.length + children.reduce((sum, child) => sum + child.rooms.length, 0)
    const canDrop = !offline && !archived && dragging !== null && !folder.roomIds.includes(dragging)
    const start = t('sessionGroups.newSessionTitle', 'New Session in “{{name}}”', {
      name: folder.name
    })
    return (
      <div key={folder.id}>
        <div
          className={cn(
            'group/row flex items-center rounded-md hover:bg-accent',
            over === folder.id && 'bg-accent ring-1 ring-inset ring-ring'
          )}
          onDragOver={(event) => {
            if (!canDrop || !event.dataTransfer.types.includes(ROOM_DRAG)) {
              return
            }
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setOver(folder.id)
          }}
          onDragLeave={(event) => {
            if (!(
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )) {
              setOver(null)
            }
          }}
          onDrop={(event) => {
            if (!canDrop || event.dataTransfer.getData(ROOM_DRAG) !== dragging) {
              return
            }
            event.preventDefault()
            event.stopPropagation()
            setOver(null)
            setDragging(null)
            void actions.move(dragging, folder.id)
          }}
        >
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            title={folder.name}
            className="h-7 min-w-0 flex-1 justify-start gap-1.5 px-1"
            onClick={() => toggle(folder.id)}
          >
            <ChevronRight
              className={cn('size-3 shrink-0 text-muted-foreground', expanded && 'rotate-90')}
            />
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{folder.name}</span>
            <span className="text-2xs font-normal tabular-nums text-muted-foreground">{count}</span>
          </Button>
          {!archived && (
            <Button
              variant="ghost"
              size="icon-xs"
              title={start}
              aria-label={start}
              className="text-muted-foreground"
              onClick={() => actions.start(folder)}
            >
              <Plus />
            </Button>
          )}
          <FolderActions
            folder={folder}
            archived={archived}
            onCreate={() => actions.create(folder)}
            onRename={() => actions.rename(folder)}
            onArchive={() => void actions.archive(folder)}
            onDissolve={() => void actions.dissolve(folder)}
          />
        </div>
        <Collapse open={expanded}>
          <div className="ml-2.5 border-l border-border pl-1.5">
            {children.map((child) => sectionRow(child, archived))}
            {rooms.map((room) => roomRow(room, folder))}
            {!count && children.length === 0 && !archived && (
              <p className="px-2 py-1 text-2xs text-muted-foreground">
                {t(
                  'sessionGroups.emptyIteration',
                  'No sessions yet. Drag one here, or start a new one.'
                )}
              </p>
            )}
          </div>
        </Collapse>
      </div>
    )
  }

  return (
    <section
      aria-label={t('sessionGroups.groupsView', 'Session Groups')}
      className="min-w-0 shrink-0 border-b border-border pb-2"
    >
      <div className="flex items-center">
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={!collapsed.has('all')}
          className="h-7 flex-1 justify-start gap-1.5 px-1 text-muted-foreground"
          onClick={() => toggle('all')}
        >
          <ChevronRight className={cn('size-3', !collapsed.has('all') && 'rotate-90')} />
          {t('sessionGroups.groupsView', 'Session Groups')}
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          title={add}
          aria-label={add}
          disabled={offline}
          className="text-muted-foreground"
          onClick={() => actions.create()}
        >
          <FolderPlus className="size-3.5" />
        </Button>
      </div>
      <Collapse open={!collapsed.has('all')}>
        <fieldset disabled={offline} className="min-w-0">
          {tree.active.map((section) => sectionRow(section, false))}
          {tree.ungrouped.length > 0 && (
            <>
              {group.roomGroups?.length ? (
                <div className="px-2 py-1 text-2xs text-muted-foreground">
                  {t('bots.groups.ungrouped', 'Ungrouped')}
                </div>
              ) : null}
              {tree.ungrouped.map((room) => roomRow(room))}
            </>
          )}
          {tree.archived.length > 0 && (
            <>
              <Button
                variant="ghost"
                size="xs"
                className="w-full justify-start gap-2 text-muted-foreground"
                aria-expanded={!collapsed.has('archive')}
                onClick={() => toggle('archive')}
              >
                <Archive />
                {t('sessionGroups.archivedGroups', 'Archived Groups')} · {tree.archived.length}
              </Button>
              <Collapse open={!collapsed.has('archive')}>
                {tree.archived.map((section) => sectionRow(section, true))}
              </Collapse>
            </>
          )}
        </fieldset>
      </Collapse>
      {actions.prompt && <SessionGroupNameDialog {...actions.prompt} onClose={actions.close} />}
    </section>
  )
}
