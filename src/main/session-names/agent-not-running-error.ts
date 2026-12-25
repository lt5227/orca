/** The agent takes a name only while it runs, and it does not run now. */
export class AgentNotRunningError extends Error {
  constructor(agent: string) {
    super(`${agent} is not running.`)
    this.name = 'AgentNotRunningError'
  }
}
