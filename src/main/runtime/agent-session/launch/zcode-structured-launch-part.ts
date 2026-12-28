import { agentSessionProviderHandleChainHead } from '#shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { agentSessionProviderHandleKey } from '#shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { pendingAgentSessionRewindFork } from '#shared/agent-session/lifecycle/rewind/agent-session-rewind'
import { hasExplicitTuiLaunchCommand } from '#shared/agent-launch/startup/tui-agent-launch-command-override'
import {
  resolveStructuredAgentCommandAsync,
  type StructuredAgentCommand
} from '../../../native-chat/agent-launch/structured-agent-command-resolution'
import type { StructuredAgentLaunchPartResolver } from './structured-agent-launch-composition'
import {
  LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV,
  NATIVE_CHAT_SCRATCH_DIR_ENV
} from '../../../native-chat/conversation-files/native-chat-visuals-delivery'
import { linkedSkillsSection } from '../../../native-chat/native-chat-skill-roots'
import { withSessionMcpToolsEnv } from '../../../mcp-servers/session-mcp-tools'
import { zcodeBotMcpServers } from '../../../bots/bot-tools-zcode'
import { zcodeStructuredLaunchArgs } from '../../../zcode/structured/launch/zcode-structured-launch-args'
import {
  readBundledZcodeAppVersion,
  zcodeBundledLaunch,
  zcodeProviderEnv
} from '../../../zcode/structured/launch/zcode-runtime-resolution'
import type {
  ZcodeLaunchModel,
  ZcodeStructuredLaunch
} from '../../../zcode/structured/session-lifecycle/zcode-structured-session-state'

import {
  ZCODE_APP_SERVER_ARGS,
  parseZcodeModelOption,
  zcodeDesktopEnvKeys
} from '../../../zcode/structured/launch/zcode-structured-launch-resolution'
type ZcodeStructuredLaunchPartDeps = {
  resolveLaunchArgs: () => Promise<string[]> | string[]
  resolveCommand?: (options?: {
    pathEnv?: string | null
    homePath?: string
  }) => StructuredAgentCommand
}

/** Derive resume identity from the durable record; zcode pins its own account home. */
export function zcodeStructuredLaunchPart(
  deps: ZcodeStructuredLaunchPartDeps
): StructuredAgentLaunchPartResolver<ZcodeStructuredLaunch> {
  return async (basis) => {
    const { record } = basis
    const environment = await basis.environment()
    const args = [
      ...zcodeStructuredLaunchArgs(await deps.resolveLaunchArgs()),
      ...ZCODE_APP_SERVER_ARGS
    ]
    const head = agentSessionProviderHandleChainHead(record.providerHandleChain)
    // An explicitly configured command outranks automatic discovery: the user pinned the
    // runtime they want, so the bundle must not silently shadow it. The bundle remains the
    // discovery default without a config — a WSL host can lack the CLI while the bundle still
    // works, and CLI resolution throws cliMissing there.
    const bundled = hasExplicitTuiLaunchCommand(basis.commandSettings(), 'zcode')
      ? null
      : await zcodeBundledLaunch(environment.PATH ?? environment.Path)
    const resolved = bundled
      ? null
      : deps.resolveCommand
        ? deps.resolveCommand({
            pathEnv: environment.PATH ?? environment.Path ?? null,
            ...(environment.HOME ? { homePath: environment.HOME } : {})
          })
        : await resolveStructuredAgentCommandAsync('zcode', basis.commandSettings(), {
            pathEnv: environment.PATH ?? environment.Path ?? null,
            ...(environment.HOME ? { homePath: environment.HOME } : {})
          })
    // The provider tables follow the runtime that actually boots: the bundle's own table for a
    // bundled launch, the CLI's for a CLI launch. The bundle's env (its app version) merges in
    // first so a bundled chat keeps the gateway's User-Agent even when a builtin table exists.
    const providerEnv = {
      ...bundled?.env,
      ...(await zcodeProviderEnv(
        bundled ? (bundled.args[0] ?? resolved?.command ?? 'zcode') : (resolved?.command ?? 'zcode')
      ))
    }
    if (providerEnv.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE === undefined) {
      // A .cjs runtime without a builtin table next to it still needs an app version for the
      // gateway's User-Agent check; the entry name itself is the identity here.
      const version = await readBundledZcodeAppVersion(
        bundled ? (bundled.args[0] ?? resolved?.command) : (resolved?.command ?? 'zcode')
      )
      if (version) {
        providerEnv.ZCODE_APP_VERSION = version
      }
    }
    // ZCode loads no linked skills folder, so every linked project's skills reach it as a list.
    const linkedSkills = await basis.linkedSkills()
    const instructions = await basis.instructions(
      linkedSkillsSection(linkedSkills, linkedSkills.projects)
    )
    const tools = await basis.toolServers()
    const model = parseZcodeModelOption(record.options?.model ?? '')
    const desktopEnvKeys = zcodeDesktopEnvKeys(environment, providerEnv)
    const env = { ...environment }
    for (const key of desktopEnvKeys) {
      delete env[key]
    }
    const command = bundled
      ? {
          command: bundled.command,
          prefixArgs: bundled.prefixArgs,
          args: [...bundled.args, ...args]
        }
      : {
          command: resolved!.command,
          prefixArgs: resolved!.prefixArgs,
          args: [...resolved!.prefixArgs, ...args]
        }
    return {
      launch: {
        command: command.command,
        prefixArgs: command.prefixArgs,
        args: command.args,
        ...(basis.permissionMode === 'own'
          ? {}
          : { permissionMode: basis.permissionMode ?? 'ask' }),
        model: model ? withSavedEffort(model, record.options?.effort) : null,
        // An owed rewind fork outranks the head: the chat continues in the fork zcode built, and
        // the open must report that continuation as a fork of the head the chain still holds.
        resumeSessionId:
          pendingAgentSessionRewindFork(record.rewind, head?.handle.nativeId)?.sessionId ??
          head?.handle.nativeId ??
          null,
        ...(head && pendingAgentSessionRewindFork(record.rewind, head.handle.nativeId)
          ? { forkedFromKey: agentSessionProviderHandleKey(head.handle) }
          : {}),
        providerEnv,
        instructions,
        mcpServers: zcodeBotMcpServers(tools),
        readOnly: basis.readOnly
      },
      env: withSessionMcpToolsEnv(env, tools),
      // Clear the enclosing desktop's runtime env plus inherited scratch paths.
      inheritedEnvToDelete: [
        ...desktopEnvKeys,
        NATIVE_CHAT_SCRATCH_DIR_ENV,
        LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV
      ],
      cliRuntimeCommand: resolved?.command
    }
  }
}

function withSavedEffort(model: ZcodeLaunchModel, effort: string | undefined): ZcodeLaunchModel {
  return effort ? { ...model, reasoningLevel: effort } : model
}
