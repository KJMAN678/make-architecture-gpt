import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import dagre from '@dagrejs/dagre'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from '@xyflow/react'
import { Database, Globe, KeyRound, Link2, PanelTop, Server, UserRound, Workflow } from 'lucide-react'
import type { ElementNode, Table, XY } from './model'
import { typeNames } from './model'
import '@xyflow/react/dist/style.css'

export const nodeIcons = {
  actor: UserRound,
  screen: PanelTop,
  api: Server,
  control: Workflow,
  table: Database,
  external: Globe,
}
type DrawingData = { item: ElementNode; table?: Table; focus: boolean }
type FlowNode = Node<DrawingData, 'object'>
function ObjectNode({ data }: NodeProps<FlowNode>) {
  const { item, table, focus } = data
  const Icon = nodeIcons[item.type] ?? Workflow
  const horizontal = !!table
  return (
    <div className={'object ' + item.type + (focus ? ' selected' : '') + (table ? ' entity' : '')}>
      <Handle type="target" position={horizontal ? Position.Left : Position.Top} />
      <div className="object-content">
        <span className="node-icon">
          <Icon />
        </span>
        <div>
          <small>
            {typeNames[item.type]} · {item.id}
          </small>
          <strong>
            {item.type === 'api' && item.path ? item.method + ' ' + item.path : item.name || '無題'}
          </strong>
        </div>
      </div>
      {table && (
        <div className="schema">
          {table.columns.map((c) => (
            <div className="column" key={c.id}>
              <span>{c.pk ? <KeyRound /> : c.refTable ? <Link2 /> : null}</span>
              <b>
                {c.name || '無題'}
                {c.required && <i title="必須"> *</i>}
              </b>
              <small>{[c.pk && 'PK', c.refTable && 'FK', c.unique && 'UK'].filter(Boolean).join(' ')}</small>
              <span>{c.type}</span>
            </div>
          ))}
        </div>
      )}
      <Handle type="source" position={horizontal ? Position.Right : Position.Bottom} />
    </div>
  )
}
const nodeTypes = { object: ObjectNode }
export type DrawingNode = { item: ElementNode; table?: Table }
export type Wire = { from: string; to: string; label: string; index: number }
type Props = {
  nodes: DrawingNode[]
  wires: Wire[]
  focus: string
  edge: number
  readOnly?: boolean
  onNode: (id: string) => void
  onEdge: (n: number) => void
  onMove: (id: string, pos: XY) => void
  onConnect: (from: string, to: string) => void
}
export function layout(nodes: DrawingNode[], wires: Wire[]) {
  const g = new dagre.graphlib.Graph()
  g.setGraph({
    rankdir: nodes[0]?.table ? 'LR' : 'TB',
    nodesep: 46,
    ranksep: nodes[0]?.table ? 120 : 54,
    marginx: 30,
    marginy: 30,
  })
  g.setDefaultEdgeLabel(() => ({}))
  nodes.forEach(({ item, table }) =>
    g.setNode(item.id, { width: table ? 295 : 198, height: table ? 80 + table.columns.length * 37 : 64 }),
  )
  wires.forEach(({ from, to }) => {
    if (g.hasNode(from) && g.hasNode(to)) g.setEdge(from, to)
  })
  dagre.layout(g)
  return nodes.map(({ item }) => {
    const { x, y, width, height } = g.node(item.id)
    return { x: x - width / 2, y: y - height / 2 }
  })
}
export function Canvas({
  nodes: objects,
  wires,
  focus,
  edge,
  onMove,
  onConnect,
  onNode,
  onEdge,
  readOnly = false,
}: Props) {
  const flow = useRef<ReactFlowInstance<FlowNode, Edge> | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const layoutKey = JSON.stringify([
    objects.map((d) => [d.item.id, d.table?.columns.length]),
    wires.map((w) => [w.from, w.to]),
  ])
  const defaults = useMemo(() => layout(objects, wires), [layoutKey])
  const drawing = useMemo<FlowNode[]>(
    () =>
      objects.map(({ item, table }, i) => ({
        id: item.id,
        type: 'object',
        position: item.position ?? defaults[i],
        data: { item, table, focus: focus === item.id },
        ariaLabel: item.id + ' ' + item.name,
        draggable: !readOnly,
        connectable: !readOnly,
      })),
    [objects, focus, readOnly, defaults],
  )
  const [nodes, setNodes, onNodesChange] = useNodesState(drawing)
  useEffect(() => {
    // Keep measured sizes and an active drag across unrelated SSE updates.
    // Resetting every node here can trigger another resize while fitting the view.
    setNodes((previous) => {
      const existing = new Map(previous.map((n) => [n.id, n]))
      return drawing.map((node) => {
        const old = existing.get(node.id)
        if (!old) return node
        return { ...old, ...node, position: old.dragging ? old.position : node.position }
      })
    })
  }, [drawing, setNodes])
  const edges: Edge[] = wires.map(({ from, to, label, index }) => ({
    id: 'link-' + index,
    source: from,
    target: to,
    label,
    type: 'smoothstep',
    style: { stroke: edge === index ? '#078364' : '#7b9490', strokeWidth: edge === index ? 2.6 : 1.6 },
    labelStyle: { fill: '#3c5350', fontSize: 11, fontWeight: 600 },
    labelBgStyle: { fill: '#f9fcfb' },
    markerEnd: { type: MarkerType.ArrowClosed, color: '#7b9490' },
    data: { index },
  }))
  // Subscribe to the outer canvas before the graph measures its children.
  // A new ancestor observer in a child resize callback defers delivery in WebKit.
  useLayoutEffect(() => {
    if (!container.current) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      // Position immediately, so a pointer-down during the first frame still
      // lands on the node the user is dragging.
      frame = requestAnimationFrame(() => flow.current?.fitView({ padding: '6%', maxZoom: 1.1 }))
    })
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  useEffect(() => {
    if (!flow.current) return
    const frame = requestAnimationFrame(() => flow.current?.fitView({ padding: '6%', maxZoom: 1.1 }))
    return () => cancelAnimationFrame(frame)
  }, [layoutKey])
  return (
    <div className="canvas" ref={container}>
      <ReactFlow<FlowNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: '6%', maxZoom: 1.1 }}
        minZoom={0.1}
        maxZoom={2.5}
        onInit={(api) => {
          flow.current = api
        }}
        onNodesChange={onNodesChange}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        onNodeDragStop={(_, n) => onMove(n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) })}
        onNodeClick={(_, n) => onNode(n.id)}
        onEdgeClick={(_, e) => onEdge(e.data?.index as number)}
        onPaneClick={() => onNode('')}
        nodesConnectable={!readOnly}
        onConnect={(e) => {
          if (!readOnly && e.source && e.target) onConnect(e.source, e.target)
        }}
      >
        <Background gap={20} size={1.25} color="#cedad6" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}
