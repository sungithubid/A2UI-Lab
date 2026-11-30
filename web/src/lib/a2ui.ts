import { object } from './json'
export { object } from './json'
import { interactiveError } from './interactive'
import { binding, pointer, safeKey, updateData } from './a2ui-data'
import { LEGACY_VERSION, legacyMessage } from './a2ui-legacy'
import definition from '../../../docs/a2ui-catalog.json'
import { orderedPrefix, type LabEvent } from './events'
export const VERSION = '1.0'
export const CATALOG = 'https://github.com/sungithubid/A2UI-Lab/catalog/v2'
export const MEDIA_TYPE = 'application/a2ui+json'
export type Node = { id: string; component: string; [key: string]: unknown }
export type Surface = {
  components: Record<string, Node>
  data: Record<string, unknown>
  catalogId?: string
  version?: string
  metadata?: Record<string, unknown>
}
export type ProtocolState = {
  surfaces: Record<string, Surface>
  issues: { seq: number; message: string }[]
}
export const emptyState = (): ProtocolState => ({ surfaces: {}, issues: [] })
export const catalog = Object.keys(definition.components)
const only = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).every((k) => keys.includes(k))
export function validMetadata(value: unknown): boolean {
  return (
    object(value) &&
    only(value, ['extensions']) &&
    (value.extensions === undefined ||
      (object(value.extensions) &&
        Object.keys(value.extensions).every((k) =>
          /^[_\p{XID_Start}][\p{XID_Continue}]*$/u.test(k),
        )))
  )
}
const dynamicString = (value: unknown) => typeof value === 'string' || binding(value)
// Dynamic literals reserve single-@ keys. @@ escapes a literal key; no code is evaluated.
function dynamic(value: unknown): boolean {
  if (value === null) return false
  if (binding(value)) return true
  if (Array.isArray(value)) return value.every(dynamic)
  if (object(value))
    return Object.entries(value).every(
      ([k, v]) => safeKey(k) && (!k.startsWith('@') || k.startsWith('@@')) && dynamic(v),
    )
  return ['string', 'boolean', 'number'].includes(typeof value)
}
function componentError(raw: Node, defaultCatalog?: string): string | undefined {
  const resolvedCatalog = raw['@catalogId'] ?? defaultCatalog
  if (resolvedCatalog !== CATALOG) return 'Missing or unsupported component catalog'
  if (raw.component === 'Surface') return 'Surface is a reserved immutable component'
  if (!catalog.includes(raw.component)) return
  const schema = definition.components[raw.component as keyof typeof definition.components]
  if (!only(raw, Object.keys(schema.properties))) return `Unsupported ${raw.component} property`
  if (raw['@metadata'] !== undefined && !validMetadata(raw['@metadata']))
    return 'Invalid component metadata'
  const a = raw['@accessibility']
  if (
    a !== undefined &&
    (!object(a) ||
      !only(a, ['label', 'description', 'live', 'hidden']) ||
      (a.label !== undefined && !dynamicString(a.label)) ||
      (a.description !== undefined && !dynamicString(a.description)) ||
      (a.live !== undefined && !['off', 'polite', 'assertive'].includes(String(a.live))) ||
      (a.hidden !== undefined && typeof a.hidden !== 'boolean' && !binding(a.hidden)))
  )
    return 'Invalid accessibility attributes'
  if (
    ['Column', 'Row'].includes(raw.component) &&
    (!Array.isArray(raw.children) ||
      !raw.children.every((v) => typeof v === 'string' && !!v && safeKey(v)))
  )
    return 'Invalid children references'
  if (
    ['Card', 'Button'].includes(raw.component) &&
    (typeof raw.child !== 'string' || !raw.child || !safeKey(raw.child))
  )
    return 'Missing child reference'
  if (
    raw.component === 'Text' &&
    (!dynamicString(raw.text) ||
      (raw.variant !== undefined && !['body', 'caption'].includes(String(raw.variant))))
  )
    return 'Invalid Text binding, value or variant'
  if (['Button', 'LabForm', 'LabApproval', 'LabChoice'].includes(raw.component)) {
    const action = raw.action
    if (
      !object(action) ||
      !only(action, ['event']) ||
      !object(action.event) ||
      !only(action.event, ['name', 'context', 'userMessage']) ||
      typeof action.event.name !== 'string' ||
      !action.event.name ||
      (action.event.context !== undefined &&
        (!object(action.event.context) || !dynamic(action.event.context))) ||
      (action.event.userMessage !== undefined && !dynamicString(action.event.userMessage))
    )
      return 'Invalid event action (catalog functions are not registered)'
  }
  if (
    raw.component === 'LabProgress' &&
    (typeof raw.percent !== 'number' ||
      !Number.isFinite(raw.percent) ||
      raw.percent < 0 ||
      raw.percent > 100)
  )
    return 'Invalid progress percentage'
  if (
    ['LabProgress', 'LabToolCall', 'LabToolResult', 'LabAlert'].includes(raw.component) &&
    typeof raw.text !== 'string'
  )
    return 'Lab component needs literal text'
  if (['LabToolCall', 'LabToolResult'].includes(raw.component) && !object(raw.value))
    return 'Tool component needs object value'
  return interactiveError(raw)
}
export function applyMessage(state: ProtocolState, input: unknown, seq = 0): ProtocolState {
  const fail = (message: string): ProtocolState => ({
    ...state,
    issues: [...state.issues, { seq, message }],
  })
  if (!object(input) || ![VERSION, LEGACY_VERSION].includes(String(input.version)))
    return fail('Invalid envelope or unsupported protocol version')
  const version = String(input.version)
  if (version === LEGACY_VERSION) input = legacyMessage(input)
  const message = input as Record<string, unknown>
  const kinds = [
    'createSurface',
    'updateComponents',
    'updateDataModel',
    'deleteSurface',
    'callRendererFunction',
    'agentFunctionResponse',
  ].filter((k) => k in message)
  if (kinds.length !== 1 || !only(message, ['version', ...kinds]))
    return fail('Expected exactly one protocol message')
  const kind = kinds[0],
    body = message[kind]
  if (kind === 'callRendererFunction')
    return fail(
      'INVALID_FUNCTION_CALL: Lab catalog registers no renderer functions; replay never executes functions',
    )
  if (kind === 'agentFunctionResponse')
    return fail('Unexpected agentFunctionResponse: no pending catalog function call')
  if (
    !object(body) ||
    typeof body.surfaceId !== 'string' ||
    !body.surfaceId ||
    !safeKey(body.surfaceId)
  )
    return fail('Missing or unsafe surface ID')
  const id = body.surfaceId,
    surface = Object.hasOwn(state.surfaces, id) ? state.surfaces[id] : undefined
  const keys: Record<string, string[]> = {
    createSurface: [
      'surfaceId',
      'catalogId',
      'components',
      'dataModel',
      'metadata',
      'sendDataModel',
    ],
    updateComponents: ['surfaceId', 'components'],
    updateDataModel: ['surfaceId', 'path', 'value'],
    deleteSurface: ['surfaceId'],
  }
  if (!only(body, keys[kind])) return fail(`Unsupported ${kind} property`)
  if (kind === 'createSurface') {
    if (surface) return fail('Surface already exists')
    if (body.catalogId !== undefined && body.catalogId !== CATALOG)
      return fail('Unsupported catalog')
    if (body.metadata !== undefined && !validMetadata(body.metadata))
      return fail('Invalid surface metadata')
    if (body.sendDataModel !== undefined && body.sendDataModel !== false)
      return fail('sendDataModel transport is not supported by the Lab')
    if (body.dataModel !== undefined && !object(body.dataModel))
      return fail('Initial data model must be an object')
    const next: ProtocolState = {
      ...state,
      surfaces: {
        ...state.surfaces,
        [id]: {
          components: {},
          data: structuredClone(body.dataModel ?? {}) as Record<string, unknown>,
          catalogId: body.catalogId as string | undefined,
          version,
          ...(body.metadata === undefined
            ? {}
            : { metadata: body.metadata as Record<string, unknown> }),
        },
      },
    }
    if (body.components === undefined) return next
    const result = applyMessage(
      next,
      { version: VERSION, updateComponents: { surfaceId: id, components: body.components } },
      seq,
    )
    return result.issues.length > state.issues.length ? { ...state, issues: result.issues } : result
  }
  if (!surface) return fail(`Missing surface: ${id}`)
  if ((surface.version ?? VERSION) !== version)
    return fail('Protocol version cannot change within a surface')
  if (kind === 'deleteSurface') {
    const surfaces = { ...state.surfaces }
    delete surfaces[id]
    return { ...state, surfaces }
  }
  if (kind === 'updateDataModel') {
    if (!Object.hasOwn(body, 'value'))
      return fail('updateDataModel requires value; use null to delete')
    if (pointer(body.path) === undefined) return fail('Invalid or unsafe data model pointer')
    try {
      return {
        ...state,
        surfaces: {
          ...state.surfaces,
          [id]: { ...surface, data: updateData(surface.data, body.path, body.value) },
        },
      }
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Invalid data model update')
    }
  }
  if (!Array.isArray(body.components) || body.components.length > 200)
    return fail('Invalid components array (maximum 200)')
  const components = { ...surface.components },
    seen = new Set<string>(),
    issues = [...state.issues]
  for (const raw of body.components) {
    if (
      !object(raw) ||
      typeof raw.id !== 'string' ||
      !raw.id ||
      !safeKey(raw.id) ||
      seen.has(raw.id) ||
      typeof raw.component !== 'string'
    )
      return fail('Invalid or duplicate component')
    seen.add(raw.id)
    const error = componentError(raw as Node, surface.catalogId)
    if (error) return fail(error)
    if (!catalog.includes(raw.component))
      issues.push({ seq, message: `Unknown component: ${raw.component}` })
    components[raw.id] = structuredClone(raw) as Node
  }
  return { ...state, issues, surfaces: { ...state.surfaces, [id]: { ...surface, components } } }
}
export function replay(events: LabEvent[], count = events.length): ProtocolState {
  return orderedPrefix(events)
    .slice(0, count)
    .reduce(
      (s, e) => (e.kind === 'a2ui.message' ? applyMessage(s, e.payload, e.seq) : s),
      emptyState(),
    )
}
export function describe(payload: unknown): {
  type: string
  surfaceId: string
  componentCount: number
} {
  if (!object(payload)) return { type: 'invalid', surfaceId: '—', componentCount: 0 }
  const key = Object.keys(payload).find((k) => k !== 'version') ?? 'invalid',
    body = payload[key]
  return {
    type: key,
    surfaceId: object(body) && typeof body.surfaceId === 'string' ? body.surfaceId : '—',
    componentCount: object(body) && Array.isArray(body.components) ? body.components.length : 0,
  }
}
