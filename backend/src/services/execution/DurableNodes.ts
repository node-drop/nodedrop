const internal = new Set([
  'human-approval',
  'repository',
  'ai-coding-agent',
  'browser-automation',
  'build-test',
])
export const durableNode = (type: string) => type === 'wait' || internal.has(type)
export const internalJob = (type: string) => internal.has(type)
