'use client'
import { useRowLabel } from '@payloadcms/ui'

/** Shows "Proteină · 12 % · min. 11,5 %" on each quality parameter row of a crop. */
export function QualityRowLabel() {
  const { data, rowNumber } = useRowLabel<{ name?: string; base?: string; limit?: string }>()
  const parts = [data?.name, data?.base, data?.limit].filter(Boolean)
  return <span>{parts.length ? parts.join(' · ') : `${(rowNumber ?? 0) + 1}`}</span>
}
