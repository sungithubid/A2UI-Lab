import { render, screen, fireEvent } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Renderer } from './renderer'
import { emptyState, applyMessage, VERSION, CATALOG } from '@/lib/a2ui'
import { Inspector } from '@/features/inspector/inspector'
it('renders a registry component and routes a normalized action', () => {
  let state = applyMessage(emptyState(), {
    version: VERSION,
    createSurface: { surfaceId: 'main', catalogId: CATALOG },
  })
  const node = {
    id: 'root',
    component: 'Button',
    child: 'label',
    action: { event: { name: 'view_errors', context: {} } },
  }
  state = applyMessage(state, {
    version: VERSION,
    updateComponents: {
      surfaceId: 'main',
      components: [node, { id: 'label', component: 'Text', text: 'View errors' }],
    },
  })
  const action = vi.fn()
  render(<Renderer state={state} runId="r" onAction={action} />)
  fireEvent.click(screen.getByRole('button', { name: 'View errors' }))
  expect(action).toHaveBeenCalledWith({
    version: VERSION,
    action: {
      name: 'view_errors',
      surfaceId: 'main',
      sourceComponentId: 'root',
      timestamp: expect.any(String),
      context: {},
    },
  })
})
it('survives unknown components and cyclic or missing references', () => {
  const state = {
    ...emptyState(),
    surfaces: {
      main: {
        data: {},
        components: {
          root: {
            id: 'root',
            component: 'Column',
            children: ['bad', 'inherited', 'root', 'missing', 'toString'],
          },
          bad: { id: 'bad', component: 'FooChart' },
          inherited: { id: 'inherited', component: 'constructor' },
        },
      },
    },
  }
  render(<Renderer state={state} runId="r" onAction={() => {}} />)
  expect(screen.getByText('Unknown component: FooChart')).toBeInTheDocument()
  expect(screen.getByText('Unknown component: constructor')).toBeInTheDocument()
  expect(screen.getByText(/Cyclic or too deep/)).toBeInTheDocument()
  expect(screen.getByText('Waiting for component: missing')).toBeInTheDocument()
  expect(screen.getByText('Waiting for component: toString')).toBeInTheDocument()
})
it('inspects sequence, validation, raw payload and parsed state', () => {
  const event = {
    id: 'e',
    runId: 'r',
    seq: 1,
    kind: 'a2ui.message',
    timestamp: '2026-10-09T00:00:00Z',
    payload: { version: VERSION, createSurface: { surfaceId: 'main', catalogId: CATALOG } },
  }
  render(<Inspector event={event} events={[event]} />)
  expect(screen.getByText('#1')).toBeInTheDocument()
  expect(screen.getByText('Valid · Lab catalog subset')).toBeInTheDocument()
  expect(screen.getByTestId('raw-json')).toHaveTextContent('createSurface')
})
it('renders safe Markdown headings and accessibility while resolving a standard 1.0 action', () => {
  const node = {
    id: 'root',
    component: 'Button',
    child: 'label',
    '@accessibility': { label: { '@path': '/label' }, description: 'Inspect saved errors' },
    action: {
      event: {
        name: 'view_errors',
        userMessage: { '@path': '/message' },
        context: { target: { '@path': '/target' }, literal: { '@@label': 'safe' } },
      },
    },
  }
  const state = applyMessage(emptyState(), {
    version: VERSION,
    createSurface: {
      surfaceId: 'main',
      catalogId: CATALOG,
      dataModel: { label: 'Inspect errors', message: 'Show errors', target: 'server' },
      components: [
        node,
        { id: 'label', component: 'Text', text: '## Errors\n\n<script>window.bad = true</script>' },
      ],
    },
  })
  const action = vi.fn()
  render(<Renderer state={state} runId="r" onAction={action} />)
  expect(screen.getByRole('heading', { name: 'Errors' })).toBeInTheDocument()
  expect(document.querySelector('script')).toBeNull()
  const button = screen.getByRole('button', { name: 'Inspect errors' })
  expect(button).toHaveAccessibleDescription('Inspect saved errors')
  fireEvent.click(button)
  expect(action).toHaveBeenCalledWith({
    version: VERSION,
    action: {
      name: 'view_errors',
      sourceComponentId: 'root',
      surfaceId: 'main',
      timestamp: expect.any(String),
      userMessage: 'Show errors',
      context: { target: 'server', literal: { '@label': 'safe' } },
    },
  })
})
