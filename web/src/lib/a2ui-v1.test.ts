import { describe, it, expect } from 'vitest'
import { applyMessage, emptyState, VERSION, CATALOG } from './a2ui'
import { LEGACY_VERSION, LEGACY_CATALOG } from './a2ui-legacy'
import { readData, resolveValue } from './a2ui-data'

const create = (body: Record<string, unknown> = {}) => ({
  version: VERSION,
  createSurface: { surfaceId: 'main', catalogId: CATALOG, ...body },
})
const update = (body: Record<string, unknown>) => ({
  version: VERSION,
  updateDataModel: { surfaceId: 'main', ...body },
})
describe('A2UI 1.0 migration', () => {
  it('creates an inline surface, resolves explicit catalogs and preserves extension metadata', () => {
    const input = create({
      catalogId: undefined,
      dataModel: { name: 'Ada' },
      metadata: { extensions: { lab_demo: { x: 1 } } },
      components: [
        {
          id: 'root',
          component: 'Text',
          '@catalogId': CATALOG,
          '@accessibility': { label: { '@path': '/name' }, live: 'polite' },
          '@metadata': { extensions: { lab_role: 'greeting' } },
          text: { '@path': '/name' },
        },
      ],
    })
    const state = applyMessage(emptyState(), input)
    expect(state.issues).toEqual([])
    expect(state.surfaces.main.metadata).toEqual({ extensions: { lab_demo: { x: 1 } } })
    expect(resolveValue(state.surfaces.main.components.root.text, state.surfaces.main.data)).toBe(
      'Ada',
    )
    const missing = applyMessage(
      emptyState(),
      create({
        catalogId: undefined,
        components: [{ id: 'root', component: 'Text', text: 'Hello' }],
      }),
    )
    expect(missing.surfaces).toEqual({})
    expect(missing.issues[0].message).toContain('catalog')
  })
  it('replaces nested data, deletes with null and never mutates an earlier prefix', () => {
    const original = applyMessage(
      emptyState(),
      create({
        dataModel: { user: { name: 'Ada', old: true }, list: ['a', 'b'], 'a/b': { '~key': 1 } },
      }),
    )
    let state = applyMessage(original, update({ path: '/user/name', value: 'Lin' }))
    state = applyMessage(state, update({ path: '/user/old', value: null }))
    state = applyMessage(state, update({ path: '/list/0', value: null }))
    state = applyMessage(state, update({ path: '/a~1b/~0key', value: 2 }))
    expect(state.issues).toEqual([])
    expect(state.surfaces.main.data.user).toEqual({ name: 'Lin' })
    expect(state.surfaces.main.data.list).toEqual(['b'])
    expect(readData(state.surfaces.main.data, '/a~1b/~0key')).toBe(2)
    expect(original.surfaces.main.data.user).toEqual({ name: 'Ada', old: true })
    expect(applyMessage(state, update({ value: null })).surfaces.main.data).toEqual({})
    expect(applyMessage(state, update({ value: { next: true } })).surfaces.main.data).toEqual({
      next: true,
    })
    expect(applyMessage(state, update({})).issues.at(-1)?.message).toContain('requires value')
  })
  it('rejects unsafe pointers and removed syntax atomically', () => {
    const state = applyMessage(emptyState(), create())
    for (const path of ['/constructor/x', '/__proto__/x', '/prototype/x', '/bad~2escape']) {
      const next = applyMessage(state, update({ path, value: 'bad' }))
      expect(next.surfaces).toEqual(state.surfaces)
      expect(next.issues).toHaveLength(1)
    }
    for (const component of [
      { id: 'root', component: 'Text', text: { path: '/old' } },
      { id: 'root', component: 'Text', text: 'Title', variant: 'h1' },
      { id: 'root', component: 'Surface', child: 'root' },
      { id: 'root', component: 'Text', text: 'Hello', '@catalogId': 'unknown' },
      {
        id: 'root',
        component: 'Text',
        text: 'Hello',
        '@metadata': { extensions: { 'bad-name': 1 } },
      },
    ]) {
      const next = applyMessage(emptyState(), create({ components: [component] }))
      expect(next.surfaces).toEqual({})
      expect(next.issues).toHaveLength(1)
    }
    expect(applyMessage(emptyState(), create({ theme: {} })).issues[0].message).toContain(
      'Unsupported',
    )
  })
  it('reads immutable legacy logs and refuses mixed versions on an existing surface', () => {
    const payloads = [
      { version: LEGACY_VERSION, createSurface: { surfaceId: 'main', catalogId: LEGACY_CATALOG } },
      {
        version: LEGACY_VERSION,
        updateComponents: {
          surfaceId: 'main',
          components: [{ id: 'root', component: 'Text', text: { path: '/text' } }],
        },
      },
      {
        version: LEGACY_VERSION,
        updateDataModel: { surfaceId: 'main', path: '/', value: { text: 'Saved' } },
      },
    ]
    const copy = structuredClone(payloads)
    const state = payloads.reduce((s, p) => applyMessage(s, p), emptyState())
    expect(state.issues).toEqual([])
    expect(state.surfaces.main.version).toBe(LEGACY_VERSION)
    expect(state.surfaces.main.components.root.text).toEqual({ '@path': '/text' })
    expect(payloads).toEqual(copy)
    expect(applyMessage(state, update({ value: null })).issues[0].message).toContain(
      'version cannot change',
    )
  })
  it('diagnoses RPC messages without executing functions during live processing or replay', () => {
    const state = applyMessage(emptyState(), {
      version: VERSION,
      callRendererFunction: {
        functionCallId: 'unsafe',
        callFunction: { '@call': 'eval', args: { code: 'throw 1' }, catalogId: CATALOG },
      },
    })
    expect(state.surfaces).toEqual({})
    expect(state.issues[0].message).toContain('INVALID_FUNCTION_CALL')
    expect(
      applyMessage(emptyState(), {
        version: VERSION,
        agentFunctionResponse: { functionCallId: 'missing', value: true },
      }).issues[0].message,
    ).toContain('Unexpected')
  })
})
