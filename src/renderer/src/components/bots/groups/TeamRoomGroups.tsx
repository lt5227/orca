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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { cn } from '@/lib/class-names'
import {
  endTeamRoomDrag,
  placeTeamRoom,
  startTeamRoomDrag,
  useTeamRoomProjects
} from '@/lib/team-room-projects'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { FolderActions, RoomActions } from './TeamRoomActions'
import { teamRoomTree, type RoomSection, type TeamRoom } from './team-room-tree'
import { ChatActionRow } from '../chats/ChatActionRow'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { ChatRecycleBin } from '../chats/ChatRecycleBin'
import { useTeamRoomRecycle } from './use-team-room-recycle'
import { useTeamRoomActions } from './use-team-room-actions'

const ROOM_DRAG = 'application/x-orca-team-room'

function useRoomExpansion() {
  const [collapsed, setCollapsed] = useState(() => new Set(['archive']))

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

  function reveal(folder?: BotRoomGroup): void {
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
  }

  return { collapsed, toggle, reveal }
}

function useRoomDrag(
  group: BotGroup,
  offline: boolean,
  move: ReturnType<typeof useTeamRoomActions>['move']
) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  function clear(): void {
    endTeamRoomDrag()
    setDragging(null)
    setOver(null)
  }

  function source(roomId: string) {
    return {
      draggable: !offline,
      onDragStart(event: React.DragEvent<HTMLButtonElement>) {
        event.stopPropagation()
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(ROOM_DRAG, roomId)
        startTeamRoomDrag(event.dataTransfer, group, roomId)
        setDragging(roomId)
      },
      onDragEnd: clear
    }
  }

  function target(folder: BotRoomGroup, archived: boolean) {
    const canDrop = !offline && !archived && dragging !== null && !folder.roomIds.includes(dragging)
    return {
      onDragOver(event: React.DragEvent<HTMLDivElement>) {
        if (!canDrop || !event.dataTransfer.types.includes(ROOM_DRAG)) {
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(folder.id)
      },
      onDragLeave(event: React.DragEvent<HTMLDivElement>) {
        if (!(
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
        )) {
          setOver(null)
        }
      },
      onDrop(event: React.DragEvent<HTMLDivElement>) {
        if (!canDrop || event.dataTransfer.getData(ROOM_DRAG) !== dragging) {
          return
        }
        event.preventDefault()
        event.stopPropagation()
        clear()
        void move(dragging, folder.id)
      }
    }
  }

  return { over, source, target }
}

function RoomButton({
  room,
  active,
  path,
  onOpen,
  drag
}: {
  room: TeamRoom
  active: boolean
  path?: string
  onOpen: () => void
  drag: ReturnType<typeof useRoomDrag>['source']
}): React.JSX.Element {
  const Icon = room.original ? Users : MessageSquare
  const button = (
    <Button
      variant="ghost-inset"
      size="menu-row"
      aria-current={active ? 'page' : undefined}
      aria-label={room.label}
      title={path ? undefined : room.label}
      className="min-w-0 flex-1"
      onClick={onOpen}
      {...drag(room.id)}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{room.label}</span>
      {path && (
        <span className="ml-auto max-w-1/2 shrink-0 truncate text-2xs text-muted-foreground">
          {path}
        </span>
      )}
    </Button>
  )
  if (!path) {
    return button
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} className="max-w-80">
        <span className="break-words">
          {room.label} · {path}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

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
  const { collapsed, toggle, reveal } = useRoomExpansion()
  const actions = useTeamRoomActions(group, reveal)
  const { recycle, restore } = useTeamRoomRecycle()
  const drag = useRoomDrag(group, offline, actions.move)
  const projects = useTeamRoomProjects(group)
  const add = t('sessionGroups.newIteration', 'New Group')

  function createMenu(folder?: BotRoomGroup): React.JSX.Element {
    return (
      <>
        <ContextMenuItem onSelect={() => actions.start(folder)}>
          <Plus />
          {t('sessionGroups.newSession', 'New Session')}
        </ContextMenuItem>
        {!folder && (
          <ContextMenuItem onSelect={() => actions.create()}>
            <FolderPlus />
            {add}
          </ContextMenuItem>
        )}
      </>
    )
  }

  function roomRow(room: TeamRoom, folder?: BotRoomGroup): React.JSX.Element {
    const active = current === room.id
    const project = projects.current(room.id)
    return (
      <ChatActionRow
        key={room.id}
        disabled={offline}
        data-current={active}
        className={cn(active && 'bg-accent')}
        label={`${t('sessionGroups.sessionActions', 'Session actions')} · ${room.label}`}
        items={(kind) => (
          <RoomActions
            kind={kind}
            onOpen={() => void actions.open(room)}
            room={room}
            folder={folder}
            targets={tree.active}
            projectGroups={projects.targets}
            projectGroupId={project?.group.id}
            onProjectChange={(target) => void placeTeamRoom(group, room.id, target)}
            onMove={(id) => void actions.move(room.id, id)}
            onRename={() => actions.renameRoom(room)}
            onRecycle={() => void recycle(group, room.id, room.label)}
          />
        )}
      >
        <RoomButton
          room={room}
          active={active}
          path={project?.path}
          onOpen={() => void actions.open(room)}
          drag={drag.source}
        />
      </ChatActionRow>
    )
  }

  function sectionRow(
    { folder, rooms, children }: RoomSection,
    archived: boolean
  ): React.JSX.Element {
    const expanded = !collapsed.has(folder.id)
    const Icon = expanded ? FolderOpen : Folder
    const count = rooms.length + children.reduce((sum, child) => sum + child.rooms.length, 0)
    const start = t('sessionGroups.newSessionTitle', 'New Session in “{{name}}”', {
      name: folder.name
    })
    return (
      <div key={folder.id}>
        <ChatActionRow
          disabled={offline}
          label={`${t('sessionGroups.iterationActions', 'Group actions')} · ${folder.name}`}
          className={cn(drag.over === folder.id && 'bg-accent ring-1 ring-inset ring-ring')}
          {...drag.target(folder, archived)}
          items={(kind) => (
            <FolderActions
              kind={kind}
              onStart={() => actions.start(folder)}
              folder={folder}
              archived={archived}
              onCreate={() => actions.create(folder)}
              onRename={() => actions.rename(folder)}
              onArchive={() => void actions.archive(folder)}
              onDissolve={() => void actions.dissolve(folder)}
            />
          )}
        >
          <Button
            variant="ghost-inset"
            size="toolbar"
            aria-expanded={expanded}
            title={folder.name}
            className="min-w-0 flex-1 justify-start"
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
              variant="ghost-muted-inset"
              size="icon-xs"
              title={start}
              aria-label={start}
              onClick={() => actions.start(folder)}
            >
              <Plus />
            </Button>
          )}
        </ChatActionRow>
        <Collapse open={expanded}>
          <div className="ml-2.5 border-l border-border pl-1.5">
            {children.map((child) => sectionRow(child, archived))}
            {rooms.map((room) => roomRow(room, folder))}
            {!count && children.length === 0 && !archived && (
              <ChatActionRow
                disabled={offline}
                items={() => createMenu(folder)}
                className="px-2 py-1 text-2xs text-muted-foreground"
              >
                {t(
                  'sessionGroups.emptyIteration',
                  'No sessions yet. Drag one here, or start a new one.'
                )}
              </ChatActionRow>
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
      <ChatActionRow disabled={offline} items={() => createMenu()}>
        <Button
          variant="ghost-muted-inset"
          size="toolbar"
          aria-expanded={!collapsed.has('all')}
          className="flex-1 justify-start"
          onClick={() => toggle('all')}
        >
          <ChevronRight className={cn('size-3', !collapsed.has('all') && 'rotate-90')} />
          {t('sessionGroups.groupsView', 'Session Groups')}
        </Button>
        <Button
          variant="ghost-muted-inset"
          size="icon-xs"
          title={add}
          aria-label={add}
          disabled={offline}
          onClick={() => actions.create()}
        >
          <FolderPlus className="size-3.5" />
        </Button>
      </ChatActionRow>
      <Collapse open={!collapsed.has('all')}>
        <fieldset disabled={offline} className="min-w-0">
          {tree.active.map((section) => sectionRow(section, false))}
          {tree.ungrouped.length > 0 && (
            <>
              {group.roomGroups?.length ? (
                <ChatActionRow
                  disabled={offline}
                  items={() => createMenu()}
                  className="px-2 py-1 text-2xs text-muted-foreground"
                >
                  {t('bots.groups.ungrouped', 'Ungrouped')}
                </ChatActionRow>
              ) : null}
              {tree.ungrouped.map((room) => roomRow(room))}
            </>
          )}
          {tree.archived.length > 0 && (
            <>
              <Button
                variant="ghost-muted-inset"
                size="menu-row"
                className="w-full"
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
          <ChatRecycleBin
            scope="team"
            owner={group}
            offline={offline}
            chats={tree.trash}
            onRestore={async (id) => {
              if (await restore(group, id)) {
                reveal(group.roomGroups?.find((folder) => folder.roomIds.includes(id)))
              }
            }}
          />
        </fieldset>
      </Collapse>
      {actions.prompt && <SessionGroupNameDialog {...actions.prompt} onClose={actions.close} />}
    </section>
  )
}
