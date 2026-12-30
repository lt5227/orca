import { useMemo, useRef, useState } from 'react'
import { ChevronRight, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { SESSION_GROUP_MENU_PARTS } from '@/components/sidebar/session-groups/session-group-menu-parts'
import { Button } from '@/components/ui/button'
import { Collapse } from '@/components/ui/collapse'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { ChatActionRow } from './ChatActionRow'
import { useChatPurge, type ChatBin } from './use-chat-purge'

export function ChatRecycleBin({
  offline,
  onRestore,
  ...bin
}: ChatBin & {
  offline: boolean
  onRestore: (id: string) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const chats = useMemo(() => {
    if (!bin.chats.length) {
      return []
    }
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' })
    return bin.chats.map((chat) => {
      const when = new Date(chat.trashedAt)
      const time = Number.isFinite(when.getTime()) ? date.format(when) : undefined
      return { ...chat, detail: [chat.detail, time].filter(Boolean).join(' · ') }
    })
  }, [bin.chats, locale])
  const purge = useChatPurge({ ...bin, chats })
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const disabled = offline || saving
  const run = async (action: () => Promise<void>) => {
    if (offline || pending.current) {
      return
    }
    pending.current = true
    setSaving(true)
    await action()
      .catch(() => toast.error(t('botTrash.unavailable', 'This chat cannot be changed right now.')))
      .finally(() => {
        pending.current = false
        setSaving(false)
      })
  }
  const title = t('botTrash.title', 'Recycle Bin')
  const actions = t('sessionGroups.sessionActions', 'Session actions')
  const restore = t('botTrash.restore', 'Restore')
  return (
    <>
      <ChatActionRow
        disabled={disabled}
        label={chats.length ? `${actions} · ${title}` : undefined}
        items={(kind) => {
          const { Item } = SESSION_GROUP_MENU_PARTS[kind]
          return (
            <Item
              disabled={!chats.length}
              variant="destructive"
              onSelect={() => void run(() => purge())}
            >
              <Trash2 />
              {t('botTrash.emptyAction', 'Empty Recycle Bin…')}
            </Item>
          )
        }}
      >
        <Button
          variant="ghost-muted-inset"
          size="menu-row"
          className="min-w-0 flex-1"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight className={cn('size-3 shrink-0', open && 'rotate-90')} />
          <Trash2 />
          {title} · {chats.length}
        </Button>
      </ChatActionRow>
      <Collapse open={open}>
        <div className="ml-2.5 border-l border-border pl-1.5">
          {chats.length === 0 && (
            <p className="px-2 py-1 text-2xs text-muted-foreground">
              {t('botTrash.empty', 'The Recycle Bin is empty.')}
            </p>
          )}
          {chats.map((chat) => {
            const recover = () => void run(() => onRestore(chat.id))
            return (
              <ChatActionRow
                key={chat.id}
                className="gap-1 py-1 pl-2"
                disabled={disabled}
                label={`${actions} · ${chat.label}`}
                items={(kind) => {
                  const { Item, Separator } = SESSION_GROUP_MENU_PARTS[kind]
                  return (
                    <>
                      <Item onSelect={recover}>
                        <RotateCcw />
                        {restore}
                      </Item>
                      <Separator />
                      <Item variant="destructive" onSelect={() => void run(() => purge(chat))}>
                        <Trash2 />
                        {t('botTrash.purgeAction', 'Delete Permanently…')}
                      </Item>
                    </>
                  )
                }}
              >
                <div className="min-w-0 flex-1" title={chat.label}>
                  <div className="truncate text-xs">{chat.label}</div>
                  {chat.detail && (
                    <div className="truncate text-2xs text-muted-foreground" title={chat.detail}>
                      {chat.detail}
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost-muted-inset"
                  size="xs"
                  disabled={disabled}
                  aria-label={`${restore} · ${chat.label}`}
                  onClick={recover}
                >
                  <RotateCcw />
                  {restore}
                </Button>
              </ChatActionRow>
            )
          })}
        </div>
      </Collapse>
    </>
  )
}
