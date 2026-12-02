/** A short, readable device from the browser's user agent. */
export function deviceOf(agent?: string | null): string {
  if (!agent) return ''
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Chrome\//.test(agent)
      ? 'Chrome'
      : /Firefox\//.test(agent)
        ? 'Firefox'
        : /Safari\//.test(agent)
          ? 'Safari'
          : ''
  const os = /iPhone|iPad/.test(agent)
    ? 'iOS'
    : /Android/.test(agent)
      ? 'Android'
      : /Mac OS X/.test(agent)
        ? 'macOS'
        : /Windows/.test(agent)
          ? 'Windows'
          : /Linux/.test(agent)
            ? 'Linux'
            : ''
  return [browser, os].filter(Boolean).join(' · ') || agent.slice(0, 40)
}

/** The moment `days` days ago, as an ISO string. */
export const daysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString()
