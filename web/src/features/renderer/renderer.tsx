import { ImageCard, FormCard, ApprovalCard, ChoiceCard } from './interactive'
import { Component, type ReactNode, type AriaAttributes } from 'react'
import { Button } from '@/components/ui/button'
import { object, VERSION, type Node, type Surface, type ProtocolState } from '@/lib/a2ui'
import { binding, resolveValue } from '@/lib/a2ui-data'
import { Markdown } from '@/features/lab/markdown'
import type { Action } from '@/lib/events'
type Props = {
  node: Node
  surface: Surface
  child: (id: string) => ReactNode
  action: (node: Node, data?: Record<string, unknown>) => void
  disabled: boolean
  accessibility?: AriaAttributes
}
const text = (n: Node, s: Surface) =>
  typeof n.text === 'string'
    ? n.text
    : binding(n.text)
      ? String(resolveValue(n.text, s.data) ?? `[Missing binding: ${n.text['@path']}]`)
      : ''
export const registry: Record<string, (p: Props) => ReactNode> = {
  LabImageCard: ImageCard,
  LabForm: FormCard,
  LabApproval: ApprovalCard,
  LabChoice: ChoiceCard,
  Text: ({ node, surface }) => (
    <div className={`render-text ${node.variant === 'caption' ? 'text-sm' : ''}`}>
      <Markdown text={text(node, surface)} />
    </div>
  ),
  Column: ({ node, child }) => (
    <div className="render-column">
      {(node.children as string[]).map((id) => (
        <div key={id}>{child(id)}</div>
      ))}
    </div>
  ),
  Row: ({ node, child }) => (
    <div className="render-row">
      {(node.children as string[]).map((id) => (
        <div key={id}>{child(id)}</div>
      ))}
    </div>
  ),
  Card: ({ node, child }) => <div className="render-card">{child(node.child as string)}</div>,
  Button: ({ node, child, action, disabled, accessibility }) => (
    <Button {...accessibility} disabled={disabled} onClick={() => action(node)}>
      {child(node.child as string)}
    </Button>
  ),
  LabProgress: ({ node, surface }) => (
    <div className="render-card">
      <p>
        {text(node, surface)} · {Number(node.percent)}%
      </p>
      <progress aria-label={text(node, surface)} value={Number(node.percent)} max={100} />
    </div>
  ),
  LabToolCall: ({ node, surface }) => (
    <details className="render-card">
      <summary>Tool call · {text(node, surface)}</summary>
      <pre>{JSON.stringify(node.value, null, 2)}</pre>
    </details>
  ),
  LabToolResult: ({ node, surface }) => (
    <details className="render-card" open>
      <summary>Tool result · {text(node, surface)}</summary>
      <pre>{JSON.stringify(node.value, null, 2)}</pre>
    </details>
  ),
  LabAlert: ({ node, surface }) => (
    <p role="alert" className="issue">
      {text(node, surface)}
    </p>
  ),
}
export function makeAction(
  surfaceId: string,
  node: Node,
  data?: Record<string, unknown>,
  surface?: Surface,
): Action {
  const event = object(node.action) && object(node.action.event) ? node.action.event : {}
  const context = resolveValue(event.context ?? {}, surface?.data ?? {}) as Record<string, unknown>
  const userMessage =
    event.userMessage === undefined
      ? undefined
      : resolveValue(event.userMessage, surface?.data ?? {})
  return {
    version: VERSION,
    action: {
      name: String(event.name ?? ''),
      surfaceId,
      sourceComponentId: node.id,
      timestamp: new Date().toISOString(),
      context: data ?? context,
      ...(typeof userMessage === 'string' ? { userMessage } : {}),
    },
  }
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <p role="alert">Renderer error. Inspect the incoming event.</p>
    ) : (
      this.props.children
    )
  }
}
export function Renderer({
  state,
  runId,
  onAction,
  disabled = false,
}: {
  state: ProtocolState
  runId: string
  onAction: (action: Action) => void
  disabled?: boolean
}) {
  return (
    <>
      {Object.entries(state.surfaces).map(([surfaceId, surface]) => {
        function render(id: string, path: string[] = []): ReactNode {
          if (path.includes(id) || path.length > 30)
            return <p role="alert">Cyclic or too deep component reference: {id}</p>
          const node = Object.hasOwn(surface.components, id) ? surface.components[id] : undefined
          if (!node) return <p className="placeholder">Waiting for component: {id}</p>
          const View = Object.hasOwn(registry, node.component)
            ? registry[node.component]
            : undefined
          if (!View)
            return (
              <details className="issue" open>
                <summary>Unknown component: {node.component}</summary>
                <pre>{JSON.stringify(node, null, 2)}</pre>
              </details>
            )
          const a = object(node['@accessibility']) ? node['@accessibility'] : {}
          const label = resolveValue(a.label, surface.data),
            description = resolveValue(a.description, surface.data)
          const descriptionId = `${runId}-${surfaceId}-${id}-description`
          const accessibility: AriaAttributes = {
            'aria-label': typeof label === 'string' ? label : undefined,
            'aria-describedby': typeof description === 'string' ? descriptionId : undefined,
            'aria-live': a.live as AriaAttributes['aria-live'],
            'aria-hidden': Boolean(resolveValue(a.hidden, surface.data)),
          }
          return (
            <div {...accessibility} role={label ? 'group' : undefined}>
              {typeof description === 'string' && (
                <span id={descriptionId} className="sr-only">
                  {description}
                </span>
              )}
              <View
                node={node}
                surface={surface}
                disabled={disabled}
                child={(next) => render(next, [...path, id])}
                accessibility={accessibility}
                action={(n, data) => onAction(makeAction(surfaceId, n, data, surface))}
              />
            </div>
          )
        }
        return (
          <section className="surface" key={surfaceId}>
            <p className="eyebrow">SURFACE / {surfaceId}</p>
            <Boundary>{render('root')}</Boundary>
          </section>
        )
      })}
      {state.issues.map((issue, i) => (
        <p role="alert" className="issue" key={i}>
          #{issue.seq} · {issue.message}
        </p>
      ))}
      {!Object.keys(state.surfaces).length && (
        <p className="placeholder">UI appears here as protocol messages arrive.</p>
      )}
    </>
  )
}
