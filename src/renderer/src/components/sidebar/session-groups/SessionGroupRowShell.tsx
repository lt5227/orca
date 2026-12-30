import { ChevronDown, Ellipsis } from 'lucide-react'
import React from 'react'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import type { SessionGroupMenuKind } from './session-group-menu-parts'

const INDENT_PX = 14

export type SessionGroupRowAction = {
  label: string
  icon: React.ReactNode
  onClick: () => void
}

/** One row of the grouped list: a click target, then controls that appear on hover. */
export function SessionGroupRowShell({
  depth,
  folded,
  leading,
  label,
  title,
  strong = false,
  muted = false,
  current = false,
  dropTarget = false,
  badge,
  trailing,
  action,
  menu,
  onClick,
  ...drag
}: {
  depth: number
  /** Set on rows that fold what is under them. */
  folded?: boolean
  leading?: React.ReactNode
  label: string
  title?: string
  strong?: boolean
  muted?: boolean
  current?: boolean
  dropTarget?: boolean
  badge?: React.ReactNode
  trailing?: React.ReactNode
  action?: SessionGroupRowAction
  menu?: { label: string; items: (kind: SessionGroupMenuKind) => React.ReactNode }
  onClick: () => void
} & Pick<
  React.HTMLAttributes<HTMLDivElement>,
  'draggable' | 'onDragStart' | 'onDragEnd'
>): React.JSX.Element {
  const row = (
    <div
      className={cn(
        'group/session-group-row relative flex h-7 min-w-0 items-center rounded-md pr-2 text-[13px] leading-4 text-foreground hover:bg-worktree-sidebar-accent',
        current && 'bg-worktree-sidebar-accent',
        dropTarget && 'bg-worktree-sidebar-accent ring-1 ring-worktree-sidebar-ring/40'
      )}
      style={{ paddingLeft: 6 + depth * INDENT_PX }}
      data-current={current ? 'true' : undefined}
      {...drag}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-sm text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
        title={title}
        aria-expanded={folded === undefined ? undefined : !folded}
        onClick={onClick}
      >
        {folded === undefined ? null : (
          <ChevronDown
            className={cn(
              'size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
              folded && '-rotate-90'
            )}
          />
        )}
        {leading}
        <span
          className={cn(
            'min-w-0 truncate',
            strong && 'font-semibold',
            muted && 'text-muted-foreground'
          )}
        >
          {label}
        </span>
        {badge}
        {trailing ? (
          <span
            className={cn(
              'ml-auto shrink-0 pl-1 text-2xs tabular-nums text-muted-foreground',
              // The controls sit on top of it and would cut it in half.
              (action || menu) &&
                'can-hover:group-hover/session-group-row:opacity-0 group-has-[[data-row-controls]_:focus-visible]/session-group-row:opacity-0 group-has-[[data-row-controls]_[data-state=open]]/session-group-row:opacity-0'
            )}
          >
            {trailing}
          </span>
        ) : null}
      </button>
      {action || menu ? (
        <div
          data-row-controls=""
          className="flex shrink-0 items-center gap-0.5 can-hover:pointer-events-none can-hover:absolute can-hover:right-1 can-hover:rounded-md can-hover:bg-worktree-sidebar-accent can-hover:pl-1 can-hover:opacity-0 group-hover/session-group-row:pointer-events-auto group-hover/session-group-row:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 has-[button[aria-expanded=true]]:pointer-events-auto has-[button[aria-expanded=true]]:opacity-100"
        >
          {action ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="icon-xs"
                  className="size-5"
                  aria-label={action.label}
                  onClick={action.onClick}
                >
                  {action.icon}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {action.label}
              </TooltipContent>
            </Tooltip>
          ) : null}
          {menu ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="icon-xs"
                  className="size-5"
                  aria-label={menu.label}
                >
                  <Ellipsis className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">{menu.items('dropdown')}</DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </div>
  )
  if (!menu) {
    return row
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent>{menu.items('context')}</ContextMenuContent>
    </ContextMenu>
  )
}
