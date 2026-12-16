import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Edit2,
  Link2,
  MapPin,
  Maximize2,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PersonNode, RelationshipEdge, Sentiment } from '../types';

interface SimNode extends PersonNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface GraphViewProps {
  nodes: PersonNode[];
  edges: RelationshipEdge[];
  offline: boolean;
  onEditPerson: (person: PersonNode) => void;
  onDeletePerson: (person: PersonNode) => void;
  onDeleteEdge: (edge: RelationshipEdge) => void;
  onConnectFrom: (person: PersonNode) => void;
}

const SENTIMENT_COLORS: Record<Sentiment, string> = {
  love: '#f43f5e',
  like: '#34d399',
  neutral: '#94a3b8',
  dislike: '#f59e0b',
  hate: '#ef4444',
};

const WIDTH = 800;
const HEIGHT = 560;

export function GraphView({
  nodes,
  edges,
  offline,
  onEditPerson,
  onDeletePerson,
  onDeleteEdge,
  onConnectFrom,
}: GraphViewProps) {
  const headingId = useId();
  const svgRef = useRef<SVGSVGElement>(null);

  const [simNodes, setSimNodes] = useState<SimNode[]>([]);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);

  const dragRef = useRef<{
    type: 'pan' | 'node';
    nodeName?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; scale: number } | null>(null);

  // Initialize & run force layout when nodes/edges change
  useEffect(() => {
    if (nodes.length === 0) {
      setSimNodes([]);
      setSelectedNode(null);
      setSelectedEdge(null);
      return;
    }

    setSimNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.name, n]));
      const cx = WIDTH / 2;
      const cy = HEIGHT / 2;
      const radius = Math.min(WIDTH, HEIGHT) * 0.3;

      const next: SimNode[] = nodes.map((n, i) => {
        const existing = prevMap.get(n.name);
        if (existing) {
          return { ...n, x: existing.x, y: existing.y, vx: 0, vy: 0 };
        }
        const angle = (2 * Math.PI * i) / Math.max(nodes.length, 1);
        return {
          ...n,
          x: cx + Math.cos(angle) * radius,
          y: cy + Math.sin(angle) * radius,
          vx: 0,
          vy: 0,
        };
      });

      // Run synchronous settling iterations for snappy layout
      const byName = new Map(next.map((n) => [n.name, n]));
      const iterations = 110;
      const repulsion = 5200;
      const springLen = 155;
      const springK = 0.045;
      const centerK = 0.014;

      for (let iter = 0; iter < iterations; iter++) {
        const alpha = 1 - iter / iterations;
        for (let i = 0; i < next.length; i++) {
          for (let j = i + 1; j < next.length; j++) {
            const a = next[i];
            const b = next[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            const distSq = dx * dx + dy * dy + 0.01;
            const dist = Math.sqrt(distSq);
            const force = (repulsion / distSq) * alpha;
            dx = (dx / dist) * force;
            dy = (dy / dist) * force;
            a.vx -= dx;
            a.vy -= dy;
            b.vx += dx;
            b.vy += dy;
          }
        }

        for (const e of edges) {
          const s = byName.get(e.source);
          const t = byName.get(e.target);
          if (!s || !t) continue;
          const dx = t.x - s.x;
          const dy = t.y - s.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const displacement = dist - springLen;
          const fx = (dx / dist) * displacement * springK * alpha;
          const fy = (dy / dist) * displacement * springK * alpha;
          s.vx += fx;
          s.vy += fy;
          t.vx -= fx;
          t.vy -= fy;
        }

        for (const n of next) {
          n.vx += (cx - n.x) * centerK * alpha;
          n.vy += (cy - n.y) * centerK * alpha;
          n.vx *= 0.82;
          n.vy *= 0.82;
          n.x = Math.max(55, Math.min(WIDTH - 55, n.x + n.vx));
          n.y = Math.max(55, Math.min(HEIGHT - 55, n.y + n.vy));
        }
      }

      return next;
    });
  }, [nodes, edges]);

  const nodeMap = useMemo(() => new Map(simNodes.map((n) => [n.name, n])), [simNodes]);

  const edgeKey = (e: RelationshipEdge) => `${e.source}-->${e.target}`;
  const reverseSet = useMemo(
    () => new Set(edges.map((e) => `${e.target}-->${e.source}`)),
    [edges]
  );

  const activeNode = selectedNode ? nodes.find((n) => n.name === selectedNode) ?? null : null;
  const activeEdge = selectedEdge
    ? edges.find((e) => edgeKey(e) === selectedEdge) ?? null
    : null;

  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * WIDTH;
    const sy = ((clientY - rect.top) / rect.height) * HEIGHT;
    return {
      x: (sx - view.x) / view.scale,
      y: (sy - view.y) / view.scale,
    };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { dist, scale: view.scale };
      dragRef.current = null;
      return;
    }

    if (!dragRef.current) {
      dragRef.current = {
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origX: view.x,
        origY: view.y,
        moved: false,
      };
    }
  };

  const handleNodePointerDown = (e: React.PointerEvent, node: SimNode) => {
    e.stopPropagation();
    const svg = svgRef.current;
    svg?.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragRef.current = {
      type: 'node',
      nodeName: node.name,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextScale = Math.max(
        0.45,
        Math.min(2.6, pinchRef.current.scale * (dist / Math.max(pinchRef.current.dist, 1)))
      );
      setView((v) => ({ ...v, scale: nextScale }));
      return;
    }

    const drag = dragRef.current;
    if (!drag) return;

    const dxPx = e.clientX - drag.startX;
    const dyPx = e.clientY - drag.startY;
    if (Math.hypot(dxPx, dyPx) > 4) {
      drag.moved = true;
    }

    if (drag.type === 'pan') {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      const sx = (dxPx / rect.width) * WIDTH;
      const sy = (dyPx / rect.height) * HEIGHT;
      setView((v) => ({ ...v, x: drag.origX + sx, y: drag.origY + sy }));
    } else if (drag.type === 'node' && drag.nodeName) {
      const pt = clientToSvg(e.clientX, e.clientY);
      setSimNodes((prev) =>
        prev.map((n) => (n.name === drag.nodeName ? { ...n, x: pt.x, y: pt.y } : n))
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && !drag.moved) {
      if (drag.type === 'node' && drag.nodeName) {
        setSelectedNode(drag.nodeName);
        setSelectedEdge(null);
      } else if (drag.type === 'pan') {
        setSelectedNode(null);
        setSelectedEdge(null);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.9;
    setView((v) => ({
      ...v,
      scale: Math.max(0.45, Math.min(2.6, v.scale * factor)),
    }));
  };

  const resetView = () => setView({ x: 0, y: 0, scale: 1 });

  return (
    <section className="panel card graph-panel" aria-labelledby={headingId}>
      <div className="panel-header">
        <div>
          <h2 id={headingId} className="panel-title">
            Relationship Network
          </h2>
          <p className="panel-subtitle">
            Drag nodes, pan, or pinch/scroll to zoom. Tap a person or edge to inspect.
          </p>
        </div>
        <div className="graph-controls" role="group" aria-label="Graph zoom controls">
          <button
            type="button"
            className="btn-icon"
            aria-label="Zoom in"
            onClick={() => setView((v) => ({ ...v, scale: Math.min(2.6, v.scale * 1.2) }))}
          >
            <ZoomIn size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn-icon"
            aria-label="Zoom out"
            onClick={() => setView((v) => ({ ...v, scale: Math.max(0.45, v.scale / 1.2) }))}
          >
            <ZoomOut size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn-icon"
            aria-label="Reset graph view"
            onClick={resetView}
          >
            <Maximize2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {nodes.length === 0 ? (
        <div className="empty-state">
          <p>No people in the graph yet.</p>
          <p className="muted">
            Use the <strong>Add</strong> tab or ask the <strong>AI Agent</strong> to record your
            first connection.
          </p>
        </div>
      ) : (
        <>
          <div className="graph-stage">
            <svg
              ref={svgRef}
              className="graph-svg"
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              role="img"
              aria-label={`Interactive relationship graph with ${nodes.length} people and ${edges.length} connections`}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
            >
              <defs>
                {(Object.keys(SENTIMENT_COLORS) as Sentiment[]).map((sent) => (
                  <marker
                    key={sent}
                    id={`arrow-${sent}`}
                    viewBox="0 0 10 10"
                    refX="26"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill={SENTIMENT_COLORS[sent]} />
                  </marker>
                ))}
              </defs>

              <g transform={`translate(${view.x}, ${view.y}) scale(${view.scale})`}>
                {/* Edges */}
                {edges.map((edge) => {
                  const s = nodeMap.get(edge.source);
                  const t = nodeMap.get(edge.target);
                  if (!s || !t) return null;

                  const key = edgeKey(edge);
                  const isSelected = selectedEdge === key;
                  const isBidirectional = reverseSet.has(key);
                  const color = SENTIMENT_COLORS[edge.sentiment] ?? '#94a3b8';

                  const dx = t.x - s.x;
                  const dy = t.y - s.y;
                  const len = Math.hypot(dx, dy) || 1;
                  const curveOffset = isBidirectional ? 28 : 0;
                  const mx = (s.x + t.x) / 2 - (dy / len) * curveOffset;
                  const my = (s.y + t.y) / 2 + (dx / len) * curveOffset;

                  const pathD = isBidirectional
                    ? `M ${s.x} ${s.y} Q ${mx} ${my} ${t.x} ${t.y}`
                    : `M ${s.x} ${s.y} L ${t.x} ${t.y}`;

                  const labelX = isBidirectional ? (s.x + 2 * mx + t.x) / 4 : mx;
                  const labelY = isBidirectional ? (s.y + 2 * my + t.y) / 4 : my;

                  return (
                    <g
                      key={key}
                      className={`graph-edge ${isSelected ? 'is-selected' : ''}`}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedEdge(key);
                        setSelectedNode(null);
                      }}
                    >
                      {/* Wide invisible hit target */}
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={18} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={color}
                        strokeWidth={isSelected ? 3.5 : 2}
                        strokeOpacity={isSelected ? 1 : 0.78}
                        markerEnd={`url(#arrow-${edge.sentiment})`}
                      />
                      <g transform={`translate(${labelX}, ${labelY})`}>
                        <rect
                          x={-36}
                          y={-11}
                          width={72}
                          height={22}
                          rx={11}
                          className="edge-label-bg"
                          stroke={color}
                          strokeWidth={isSelected ? 1.8 : 1}
                        />
                        <text textAnchor="middle" dy="0.35em" className="edge-label-text">
                          {edge.type.length > 11 ? `${edge.type.slice(0, 10)}…` : edge.type}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* Nodes */}
                {simNodes.map((node) => {
                  const isSelected = selectedNode === node.name;
                  const radius = Math.min(30, 20 + node.connections * 1.6);
                  return (
                    <g
                      key={node.name}
                      transform={`translate(${node.x}, ${node.y})`}
                      className={`graph-node ${isSelected ? 'is-selected' : ''}`}
                      onPointerDown={(ev) => handleNodePointerDown(ev, node)}
                    >
                      {isSelected && (
                        <circle r={radius + 6} className="node-halo" />
                      )}
                      <circle r={radius} className="node-circle" />
                      <text textAnchor="middle" dy="0.35em" className="node-initials">
                        {node.name.slice(0, 2).toUpperCase()}
                      </text>
                      <text y={radius + 16} textAnchor="middle" className="node-name">
                        {node.name}
                      </text>
                      {node.location && (
                        <text y={radius + 30} textAnchor="middle" className="node-loc">
                          {node.location}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>

          <div className="legend-row" aria-label="Sentiment color legend">
            {(Object.keys(SENTIMENT_COLORS) as Sentiment[]).map((sent) => (
              <span key={sent} className="legend-item">
                <span
                  className="legend-dot"
                  style={{ backgroundColor: SENTIMENT_COLORS[sent] }}
                  aria-hidden="true"
                />
                {sent}
              </span>
            ))}
          </div>

          {activeNode && (
            <div className="inspector-card">
              <div className="inspector-info">
                <strong>{activeNode.name}</strong>
                <span className="muted inline-meta">
                  <MapPin size={14} aria-hidden="true" />
                  {activeNode.location || 'No location'} · {activeNode.connections}{' '}
                  {activeNode.connections === 1 ? 'connection' : 'connections'}
                </span>
              </div>
              <div className="inspector-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={offline}
                  onClick={() => onConnectFrom(activeNode)}
                >
                  <Link2 size={15} aria-hidden="true" />
                  <span>Connect</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={offline}
                  onClick={() => onEditPerson(activeNode)}
                >
                  <Edit2 size={15} aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger-ghost"
                  disabled={offline}
                  aria-label={`Delete ${activeNode.name}`}
                  onClick={() => onDeletePerson(activeNode)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {activeEdge && (
            <div className="inspector-card">
              <div className="inspector-info">
                <strong>
                  {activeEdge.source} → {activeEdge.target}
                </strong>
                <span className="inline-meta">
                  <span className={`badge badge-${activeEdge.sentiment}`}>{activeEdge.type}</span>
                  <span className="muted">Sentiment: {activeEdge.sentiment}</span>
                </span>
              </div>
              <div className="inspector-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-danger-ghost"
                  disabled={offline}
                  onClick={() => {
                    onDeleteEdge(activeEdge);
                    setSelectedEdge(null);
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
