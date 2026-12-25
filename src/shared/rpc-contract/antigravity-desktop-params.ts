import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const AntigravityDesktopSyncParams = lazyZodSchema(() =>
  z.strictObject({ sessionId: z.string().min(1).max(256).optional() })
)
