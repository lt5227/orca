import React, { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useFieldError, useSubmitAttempt } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { SESSION_GROUP_NAME_MAX_LENGTH } from '#shared/session-groups/session-group-types'

export function SessionGroupNameDialog({
  title,
  description,
  label,
  placeholder,
  initialName,
  submitLabel,
  allowEmpty = false,
  children,
  disabled = false,
  onClose,
  onSubmit
}: {
  title: string
  description: string
  label: string
  placeholder?: string
  initialName: string
  submitLabel: string
  allowEmpty?: boolean
  children?: React.ReactNode
  disabled?: boolean
  onClose: () => void
  /** Settles true once saved; the dialog stays open otherwise. */
  onSubmit: (name: string) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const inputId = useId()
  const [name, setName] = useState(initialName)
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useSubmitAttempt(true)
  const invalid = !allowEmpty && !name.trim()
  const error = useFieldError(attempted && invalid)
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    setAttempted(true)
    if (invalid || saving || disabled) {
      return
    }
    setSaving(true)
    if (await onSubmit(name.trim())) {
      onClose()
    } else {
      setSaving(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm sm:max-w-sm">
        <DialogHeader>
          <DialogTitle size="compact">{title}</DialogTitle>
          <DialogDescription size="compact">{description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {children}
          <div className="space-y-1">
            <Label htmlFor={inputId} variant="settings">
              {label}
            </Label>
            <Input
              id={inputId}
              {...error.props}
              autoFocus
              value={name}
              placeholder={placeholder}
              maxLength={SESSION_GROUP_NAME_MAX_LENGTH}
              className="h-8"
              onFocus={(event) => event.target.select()}
              onChange={(event) => setName(event.target.value)}
            />
            {error.hint}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t('sessionGroups.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving || disabled}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
