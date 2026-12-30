import { useState } from 'react'
import { ChevronRight, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapse } from '@/components/ui/collapse'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function ChatRecycleBin({
  chats,
  onRestore
}: {
  chats: { id: string; label: string; detail?: string }[]
  onRestore: (id: string) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const restore = async (id: string) => {
    if (saving) {
      return
    }
    setSaving(true)
    try {
      await onRestore(id)
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <Button
        variant="ghost-muted-inset"
        size="menu-row"
        className="w-full"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight className={cn('size-3 shrink-0', open && 'rotate-90')} />
        <Trash2 />
        {t('botTrash.title', 'Recycle Bin')} · {chats.length}
      </Button>
      <Collapse open={open}>
        <div className="ml-2.5 border-l border-border pl-1.5">
          {chats.length === 0 && (
            <p className="px-2 py-1 text-2xs text-muted-foreground">
              {t('botTrash.empty', 'The Recycle Bin is empty.')}
            </p>
          )}
          {chats.map((chat) => {
            const path = chat.detail
            return (
              <div key={chat.id} className="flex min-w-0 items-center gap-1 py-1 pl-2">
                <div className="min-w-0 flex-1" title={chat.label}>
                  <div className="truncate text-xs">{chat.label}</div>
                  {path && (
                    <div className="truncate text-2xs text-muted-foreground" title={path}>
                      {path}
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost-muted-inset"
                  size="xs"
                  disabled={saving}
                  aria-label={`${t('botTrash.restore', 'Restore')} · ${chat.label}`}
                  onClick={() => void restore(chat.id)}
                >
                  <RotateCcw />
                  {t('botTrash.restore', 'Restore')}
                </Button>
              </div>
            )
          })}
        </div>
      </Collapse>
    </>
  )
}
