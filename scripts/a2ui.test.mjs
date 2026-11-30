import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const require = createRequire(new URL('../web/package.json', import.meta.url))
const { default: Ajv2020 } = require('ajv/dist/2020.js')
const base = 'https://a2ui.org/specification/v1_0/'
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const spec = (name) => read(`../internal/a2ui/spec/v1_0/${name}.json`)

function validators() {
  const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false })
  const common = spec('common_types')
  const definition = spec('catalog_definition')
  ajv.addSchema(common)
  ajv.addSchema(definition)
  const catalog = read('../docs/a2ui-catalog.json')
  assert.equal(catalog.protocolVersion, '1.0')
  assert.equal(catalog.catalogId, catalog.$id)
  const validCatalog = ajv.compile(definition)
  assert.ok(validCatalog(catalog), JSON.stringify(validCatalog.errors))
  // The protocol's relative catalog.json references resolve to the selected Lab catalog.
  ajv.addSchema({
    ...catalog,
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: base + 'catalog.json',
  })
  return {
    agent: ajv.compile(spec('agent_to_renderer')),
    renderer: ajv.compile(spec('renderer_to_agent')),
  }
}

test('all persisted Mock scenarios and action continuations conform to official A2UI 1.0 schemas', () => {
  const { agent, renderer } = validators()
  const dir = mkdtempSync(join(tmpdir(), 'a2ui-conformance-'))
  try {
    const output = join(dir, 'events.json')
    execFileSync(
      'go',
      ['test', './internal/modules/lab', '-run', '^TestA2UIConformance$', '-count=1'],
      {
        cwd: new URL('..', import.meta.url),
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(([key]) => !key.startsWith('APP_')),
          ),
          APP_ENV_FILE: '-',
          A2UI_CONFORMANCE_OUTPUT: output,
        },
        stdio: 'pipe',
      },
    )
    const events = JSON.parse(readFileSync(output, 'utf8'))
    let messages = 0,
      actions = 0
    for (const event of events) {
      const validate =
        event.kind === 'a2ui.message' ? agent : event.kind === 'a2ui.action' ? renderer : undefined
      if (!validate) continue
      assert.ok(
        validate(event.payload),
        `${event.runId}#${event.seq}: ${JSON.stringify(validate.errors)}\n${JSON.stringify(event.payload)}`,
      )
      if (event.kind === 'a2ui.message') messages++
      else actions++
    }
    assert.ok(messages > 30, `Only ${messages} protocol messages`)
    assert.equal(actions, 4)
    assert.equal(agent({ version: 'v0.9.1', createSurface: { surfaceId: 'main' } }), false)
    assert.equal(agent({ version: '1.0', updateDataModel: { surfaceId: 'main' } }), false)
    assert.equal(agent({ version: '1.0', createSurface: { surfaceId: 'main', theme: {} } }), false)
    assert.equal(
      agent({
        version: '1.0',
        createSurface: {
          surfaceId: 'main',
          components: [{ id: 'root', component: 'Text', text: { path: '/old' } }],
        },
      }),
      false,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
