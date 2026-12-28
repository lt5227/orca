import type { ZcodeLaunchModel } from '../session-lifecycle/zcode-structured-session-state'

export const ZCODE_APP_SERVER_ARGS = ['app-server', '--stdio'] as const

/**
 * Parse a model option value (`providerId/modelId`) back into a session/create selection.
 * Values without the separator are not zcode selections and launch with zcode's own default.
 */
export function parseZcodeModelOption(value: string): ZcodeLaunchModel | null {
  const separator = value.indexOf('/')
  if (separator <= 0 || separator === value.length - 1) {
    return null
  }
  const providerId = value.slice(0, separator)
  const modelId = value.slice(separator + 1)
  return /^[a-z0-9:_-]+$/i.test(providerId) && /^[A-Za-z0-9._-]+$/.test(modelId)
    ? { providerId, modelId }
    : null
}

export function formatZcodeModelOption(model: { providerId: string; modelId: string }): string {
  return `${model.providerId}/${model.modelId}`
}

/**
 * ZCode desktop's own runtime env (ZCODE_SESSION_ID, ZCODE_BASE_URL, …) leaks into every process
 * it hosts. A chat backend that inherits them boots as a managed desktop surface — its
 * session/create schema differs and the push is refused — so a headless chat strips them all,
 * keeping only user-set overrides and the provider tables the launch adds itself.
 */
/**
 * The ZCODE_* variables a desktop parent may legitimately hand down (its own home and the
 * credential seal); every other ZCODE_* key is stripped from the child environment.
 */
export const ZCODE_INHERITED_ENV_KEEP = new Set(['ZCODE_HOME', 'ZCODE_CREDENTIAL_SECRET'])

/**
 * The inherited desktop runtime keys a zcode child must not see. The managed spawn merges the
 * process environment beneath `launch.env` and applies `envToDelete` after that merge, so the
 * scan must cover the same base the spawn merges (process env included — an agent-resolved
 * environment may have dropped keys the child would still inherit) and keys the launch itself
 * sets must stay off this list.
 */
export function zcodeDesktopEnvKeys(
  environment: NodeJS.ProcessEnv,
  launchEnv?: Readonly<Record<string, string>>
): string[] {
  return Object.keys({ ...process.env, ...environment }).filter(
    (key) =>
      key.startsWith('ZCODE_') &&
      !ZCODE_INHERITED_ENV_KEEP.has(key) &&
      (launchEnv === undefined || launchEnv[key] === undefined)
  )
}
