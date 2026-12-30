import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { SessionGroupMenuKind } from '@/components/sidebar/session-groups/session-group-menu-parts'
import { cn } from '@/lib/class-names'

/** A row's ⋯ and right-click share the same actions without changing the selected room. */
export function ChatActionRow({
  label,
  disabled,
  items,
  children,
  className,
  ...row
}: React.ComponentPropsWithoutRef<'div'> & {
  label?: string
  disabled: boolean
  items: (kind: SessionGroupMenuKind) => React.ReactNode
}): React.JSX.Element {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={disabled}>
        <div
          {...row}
          className={cn(
            'group/row flex min-w-0 items-center rounded-md hover:bg-accent data-[state=open]:bg-accent',
            className
          )}
        >
          {children}
          {label && (
            <DropdownMenu modal={false}>
              <span className="flex shrink-0 opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100">
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost-muted-inset"
                    size="icon-xs"
                    aria-label={label}
                    disabled={disabled}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
              </span>
              <DropdownMenuContent align="end" className="max-w-64">
                {items('dropdown')}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="max-w-64">{items('context')}</ContextMenuContent>
    </ContextMenu>
  )
}
