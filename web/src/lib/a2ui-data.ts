import { object } from './json'

export const safeKey = (key: string) => !['__proto__', 'constructor', 'prototype'].includes(key)
export function pointer(path: unknown): string[] | undefined {
  if (path === undefined || path === '' || path === '/') return []
  if (typeof path !== 'string' || !path.startsWith('/') || /~(?![01])/u.test(path)) return
  const parts = path
    .slice(1)
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
  return parts.every((p) => p.length > 0 && safeKey(p)) ? parts : undefined
}
export function binding(value: unknown): value is { '@path': string } {
  return (
    object(value) &&
    Object.keys(value).length === 1 &&
    typeof value['@path'] === 'string' &&
    pointer(value['@path']) !== undefined
  )
}
export function readData(data: Record<string, unknown>, path: string): unknown {
  const parts = pointer(path)
  if (!parts) return undefined
  let result: unknown = data
  for (const key of parts) {
    if ((!object(result) && !Array.isArray(result)) || !Object.hasOwn(result, key)) return undefined
    result = (result as Record<string, unknown>)[key]
  }
  return result
}
export function resolveValue(value: unknown, data: Record<string, unknown>): unknown {
  if (binding(value)) return readData(data, value['@path'])
  if (Array.isArray(value)) return value.map((v) => resolveValue(v, data))
  if (object(value))
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k.startsWith('@@') ? k.slice(1) : k,
        resolveValue(v, data),
      ]),
    )
  return value
}

// Clone the branch before changing it; a replay prefix must never mutate an older state.
export function updateData(
  data: Record<string, unknown>,
  path: unknown,
  value: unknown,
): Record<string, unknown> {
  const parts = pointer(path)
  if (!parts) throw new Error('Invalid or unsafe data model pointer')
  if (!parts.length) {
    if (value !== null && !object(value))
      throw new Error('Root data model must be an object or null')
    return value === null ? {} : (structuredClone(value) as Record<string, unknown>)
  }
  const root = structuredClone(data)
  let target: Record<string, unknown> | unknown[] = root
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i]
    if (Array.isArray(target) && !/^(0|[1-9]\d*)$/.test(key)) throw new Error('Invalid array index')
    if (Array.isArray(target) && Number(key) >= target.length)
      throw new Error('Array index out of bounds')
    const record = target as Record<string, unknown>
    if (i === parts.length - 1) {
      if (value === null) {
        if (Array.isArray(target)) target.splice(Number(key), 1)
        else delete record[key]
      } else record[key] = structuredClone(value)
    } else {
      if (!Object.hasOwn(record, key)) record[key] = {}
      const child = record[key]
      if (!object(child) && !Array.isArray(child))
        throw new Error('Data model pointer crosses a scalar')
      target = child
    }
  }
  return root
}
