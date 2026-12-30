import {
  Archive,
  ArchiveRestore,
  Check,
  Eraser,
  FolderOutput,
  FolderPlus,
  FolderTree,
  ArrowUpRight,
  Plus,
  Pencil,
  Trash2
} from 'lucide-react'
import type { BotRoomGroup } from '#shared/bots/groups/bot-group'
import type { SessionGroup } from '#shared/session-groups/session-group-types'
import {
  SESSION_GROUP_MENU_PARTS,
  type SessionGroupMenuKind
} from '@/components/sidebar/session-groups/session-group-menu-parts'
import { useTranslate } from '@/i18n/use-translate'
import type { RoomSection, TeamRoom } from './team-room-tree'

export function FolderActions({
  kind,
  onStart,
  folder,
  archived,
  onCreate,
  onRename,
  onArchive,
  onDissolve
}: {
  kind: SessionGroupMenuKind
  onStart: () => void
  folder: BotRoomGroup
  archived: boolean
  onCreate: () => void
  onRename: () => void
  onArchive: () => void
  onDissolve: () => void
}): React.JSX.Element {
  const { Item, Separator } = SESSION_GROUP_MENU_PARTS[kind]
  const t = useTranslate()
  return (
    <>
      {!archived && (
        <Item onSelect={onStart}>
          <Plus />
          {t('sessionGroups.newSession', 'New Session')}
        </Item>
      )}
      {!folder.parentId && !archived && (
        <Item onSelect={onCreate}>
          <FolderPlus />
          {t('sessionGroups.newSubgroup', 'New Subgroup')}
        </Item>
      )}
      <Item onSelect={onRename}>
        <Pencil />
        {t('sessionGroups.rename', 'Rename…')}
      </Item>
      {!folder.parentId && (
        <Item onSelect={onArchive}>
          {archived ? <ArchiveRestore /> : <Archive />}
          {archived
            ? t('sessionGroups.unarchive', 'Restore from Archive')
            : t('sessionGroups.archive', 'Archive')}
        </Item>
      )}
      <Separator />
      <Item variant="destructive" onSelect={onDissolve}>
        <Trash2 />
        {t('sessionGroups.dissolveAction', 'Dissolve…')}
      </Item>
    </>
  )
}

function MoveTargets({
  kind,
  targets,
  current,
  onMove
}: {
  targets: RoomSection[]
  kind: SessionGroupMenuKind
  current?: string
  onMove: (id: string) => void
}): React.JSX.Element {
  const { Item, Label } = SESSION_GROUP_MENU_PARTS[kind]
  const t = useTranslate()
  return (
    <>
      <Label>{t('sessionGroups.moveToGroup', 'Move to Group')}</Label>
      {targets
        .flatMap((root) => [root, ...root.children])
        .map(({ folder }) => (
          <Item
            key={folder.id}
            disabled={folder.id === current}
            inset={folder.parentId ? true : undefined}
            onSelect={() => onMove(folder.id)}
          >
            <span className="flex-1 truncate" title={folder.name}>
              {folder.name}
            </span>
            {folder.id === current && <Check />}
          </Item>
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
  kind,
  projectGroups,
  projectGroupId,
  onProjectChange
}: ProjectActions & { kind: SessionGroupMenuKind }): React.JSX.Element {
  const { Item, Separator, Sub, SubTrigger, SubContent } = SESSION_GROUP_MENU_PARTS[kind]
  const t = useTranslate()
  return (
    <Sub>
      <SubTrigger>
        <FolderTree />
        {t('sessionGroups.projectGroup', 'Project Group')}
      </SubTrigger>
      <SubContent
        {...(kind === 'dropdown' ? { scrollable: true } : {})}
        className="max-w-80 max-h-80 overflow-y-auto scrollbar-sleek"
      >
        {projectGroupId && (
          <Item onSelect={() => onProjectChange(null)}>
            <FolderOutput />
            {t('sessionGroups.unlinkTeamChat', 'Remove from Project Group')}
          </Item>
        )}
        {projectGroupId && projectGroups.length > 0 && <Separator />}
        {projectGroups.map(({ group, path }) => (
          <Item
            key={group.id}
            disabled={group.id === projectGroupId}
            onSelect={() => onProjectChange(group)}
          >
            <span className="flex-1 truncate" title={path}>
              {path}
            </span>
            {group.id === projectGroupId && <Check />}
          </Item>
        ))}
      </SubContent>
    </Sub>
  )
}

export function RoomActions({
  kind,
  onOpen,
  room,
  folder,
  targets,
  onMove,
  onRename,
  onRecycle,
  ...projects
}: ProjectActions & {
  kind: SessionGroupMenuKind
  onOpen: () => void
  room: TeamRoom
  folder?: BotRoomGroup
  targets: RoomSection[]
  onMove: (id?: string) => void
  onRecycle: () => void
  onRename: () => void
}): React.JSX.Element | null {
  const { Item, Separator } = SESSION_GROUP_MENU_PARTS[kind]
  const t = useTranslate()
  const hasProjects = projects.projectGroups.length > 0 || !!projects.projectGroupId
  return (
    <>
      <Item onSelect={onOpen}>
        <ArrowUpRight />
        {t('bots.chats.open', 'Open')}
      </Item>
      {!room.original && (
        <Item onSelect={onRename}>
          <Pencil />
          {t('sessionGroups.rename', 'Rename…')}
        </Item>
      )}
      {hasProjects && <ProjectMenu kind={kind} {...projects} />}
      {folder && (
        <Item onSelect={() => onMove()}>
          <FolderOutput />
          {t('sessionGroups.removeFromGroup', 'Remove from Group')}
        </Item>
      )}
      {targets.length > 0 && (
        <>
          {(!room.original || folder || hasProjects) && <Separator />}
          <MoveTargets kind={kind} targets={targets} current={folder?.id} onMove={onMove} />
        </>
      )}
      <Separator />
      <Item variant="destructive" onSelect={onRecycle}>
        {room.original ? <Eraser /> : <Trash2 />}
        {room.original
          ? t('botTrash.clear', 'Clear Context')
          : t('botTrash.move', 'Move to Recycle Bin')}
      </Item>
    </>
  )
}
