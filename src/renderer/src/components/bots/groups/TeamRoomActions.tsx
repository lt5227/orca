import {
  Archive,
  ArchiveRestore,
  Check,
  Eraser,
  FolderOutput,
  FolderPlus,
  FolderTree,
  MoreHorizontal,
  Pencil,
  Trash2
} from 'lucide-react'
import type { BotRoomGroup } from '#shared/bots/groups/bot-group'
import type { SessionGroup } from '#shared/session-groups/session-group-types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { RoomSection, TeamRoom } from './team-room-tree'

function Actions({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <DropdownMenu>
      <span className="flex shrink-0 opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost-muted-inset" size="icon-xs" aria-label={label}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
      </span>
      <DropdownMenuContent align="end" className="max-w-64">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function FolderActions({
  folder,
  archived,
  onCreate,
  onRename,
  onArchive,
  onDissolve
}: {
  folder: BotRoomGroup
  archived: boolean
  onCreate: () => void
  onRename: () => void
  onArchive: () => void
  onDissolve: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Actions label={`${t('sessionGroups.iterationActions', 'Group actions')} · ${folder.name}`}>
      {!folder.parentId && !archived && (
        <DropdownMenuItem onSelect={onCreate}>
          <FolderPlus />
          {t('sessionGroups.newSubgroup', 'New Subgroup')}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={onRename}>
        <Pencil />
        {t('sessionGroups.rename', 'Rename…')}
      </DropdownMenuItem>
      {!folder.parentId && (
        <DropdownMenuItem onSelect={onArchive}>
          {archived ? <ArchiveRestore /> : <Archive />}
          {archived
            ? t('sessionGroups.unarchive', 'Restore from Archive')
            : t('sessionGroups.archive', 'Archive')}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={onDissolve}>
        <Trash2 />
        {t('sessionGroups.dissolveAction', 'Dissolve…')}
      </DropdownMenuItem>
    </Actions>
  )
}

function MoveTargets({
  targets,
  current,
  onMove
}: {
  targets: RoomSection[]
  current?: string
  onMove: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <DropdownMenuLabel>{t('sessionGroups.moveToGroup', 'Move to Group')}</DropdownMenuLabel>
      {targets
        .flatMap((root) => [root, ...root.children])
        .map(({ folder }) => (
          <DropdownMenuItem
            key={folder.id}
            disabled={folder.id === current}
            inset={folder.parentId ? true : undefined}
            onSelect={() => onMove(folder.id)}
          >
            <span className="flex-1 truncate" title={folder.name}>
              {folder.name}
            </span>
            {folder.id === current && <Check />}
          </DropdownMenuItem>
        ))}
    </>
  )
}

type ProjectActions = {
  projectGroups: readonly { group: SessionGroup; path: string }[]
  projectGroupId?: string
  onProjectChange: (target: SessionGroup | null) => void
}

function ProjectMenu({
  projectGroups,
  projectGroupId,
  onProjectChange
}: ProjectActions): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FolderTree />
        {t('sessionGroups.projectGroup', 'Project Group')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent scrollable className="max-w-80">
        {projectGroupId && (
          <DropdownMenuItem onSelect={() => onProjectChange(null)}>
            <FolderOutput />
            {t('sessionGroups.unlinkTeamChat', 'Remove from Project Group')}
          </DropdownMenuItem>
        )}
        {projectGroupId && projectGroups.length > 0 && <DropdownMenuSeparator />}
        {projectGroups.map(({ group, path }) => (
          <DropdownMenuItem
            key={group.id}
            disabled={group.id === projectGroupId}
            onSelect={() => onProjectChange(group)}
          >
            <span className="flex-1 truncate" title={path}>
              {path}
            </span>
            {group.id === projectGroupId && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function RoomActions({
  room,
  folder,
  targets,
  onMove,
  onRename,
  onRecycle,
  ...projects
}: ProjectActions & {
  room: TeamRoom
  folder?: BotRoomGroup
  targets: RoomSection[]
  onMove: (id?: string) => void
  onRecycle: () => void
  onRename: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const hasProjects = projects.projectGroups.length > 0 || !!projects.projectGroupId
  return (
    <Actions label={`${t('sessionGroups.sessionActions', 'Session actions')} · ${room.label}`}>
      {!room.original && (
        <DropdownMenuItem onSelect={onRename}>
          <Pencil />
          {t('sessionGroups.rename', 'Rename…')}
        </DropdownMenuItem>
      )}
      {hasProjects && <ProjectMenu {...projects} />}
      {folder && (
        <DropdownMenuItem onSelect={() => onMove()}>
          <FolderOutput />
          {t('sessionGroups.removeFromGroup', 'Remove from Group')}
        </DropdownMenuItem>
      )}
      {targets.length > 0 && (
        <>
          {(!room.original || folder || hasProjects) && <DropdownMenuSeparator />}
          <MoveTargets targets={targets} current={folder?.id} onMove={onMove} />
        </>
      )}
      {(!room.original || hasProjects || folder || targets.length > 0) && <DropdownMenuSeparator />}
      <DropdownMenuItem variant="destructive" onSelect={onRecycle}>
        {room.original ? <Eraser /> : <Trash2 />}
        {room.original
          ? t('botTrash.clear', 'Clear Context')
          : t('botTrash.move', 'Move to Recycle Bin')}
      </DropdownMenuItem>
    </Actions>
  )
}
