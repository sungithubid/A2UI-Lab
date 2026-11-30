import { object } from './json'

export const LEGACY_VERSION = 'v0.9.1'
export const LEGACY_CATALOG = 'https://github.com/sungithubid/A2UI-Lab/catalog/v1'

// Read adapter only. Keep the stored event and the old catalog identity intact.
export function legacyMessage(input: Record<string, unknown>): Record<string, unknown> {
  const result = structuredClone(input)
  result.version = '1.0'
  if (object(result.createSurface) && result.createSurface.catalogId === LEGACY_CATALOG)
    result.createSurface.catalogId = 'https://github.com/sungithubid/A2UI-Lab/catalog/v2'
  if (object(result.updateComponents) && Array.isArray(result.updateComponents.components)) {
    for (const node of result.updateComponents.components) {
      if (object(node) && object(node.text) && typeof node.text.path === 'string')
        node.text = { '@path': node.text.path }
    }
  }
  if (object(result.updateDataModel) && !Object.hasOwn(result.updateDataModel, 'value'))
    result.updateDataModel.value = null
  return result
}
