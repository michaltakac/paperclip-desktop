import { useMemo } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from "reactflow";
import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { Empty, Loading } from "../components/ui";
import { formatCents } from "../lib/format";
import { agentStatusColor, colorForId } from "../lib/status";
import type { Agent, OrgNode } from "../types";

const NODE_W = 212;
const NODE_H = 98;
const H_GAP = 34;
const V_GAP = 76;

interface NodeData {
  name: string;
  role: string;
  status: string;
  spendCents?: number;
  budgetCents?: number;
}

function AgentNode({ data }: NodeProps<NodeData>) {
  const color = colorForId(data.name);
  const statusColor = agentStatusColor(data.status);
  const letters = data.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div className="agent-node">
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <div className="agent-node__top">
        <div
          className="agent-node__avatar"
          style={{ background: `linear-gradient(135deg, ${color}, ${color}aa)` }}
        >
          {letters || "?"}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="agent-node__name">{data.name}</div>
          <div className="agent-node__role">{data.role?.replace(/_/g, " ")}</div>
        </div>
      </div>
      <div className="agent-node__foot">
        <span className="agent-node__status" style={{ color: statusColor }}>
          <span className="stat__dot" style={{ background: statusColor, width: 7, height: 7 }} />
          {data.status}
        </span>
        {data.spendCents !== undefined && (
          <span className="agent-node__spend">{formatCents(data.spendCents)}</span>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </div>
  );
}

const nodeTypes = { agent: AgentNode };

function buildGraph(
  roots: OrgNode[],
  agentsById: Map<string, Agent>,
): { nodes: Node<NodeData>[]; edges: Edge[] } {
  const nodes: Node<NodeData>[] = [];
  const edges: Edge[] = [];
  let cursorX = 0;

  function place(node: OrgNode, depth: number): number {
    const agent = agentsById.get(node.id);
    let x: number;
    if (!node.reports || node.reports.length === 0) {
      x = cursorX * (NODE_W + H_GAP);
      cursorX += 1;
    } else {
      const childXs = node.reports.map((child) => {
        edges.push({
          id: `${node.id}-${child.id}`,
          source: node.id,
          target: child.id,
          type: "smoothstep",
          style: { stroke: "#2a2a3c", strokeWidth: 1.6 },
        });
        return place(child, depth + 1);
      });
      x = (Math.min(...childXs) + Math.max(...childXs)) / 2;
    }

    nodes.push({
      id: node.id,
      type: "agent",
      position: { x, y: depth * (NODE_H + V_GAP) },
      data: {
        name: node.name,
        role: node.role,
        status: agent?.status ?? node.status,
        spendCents: agent?.spentMonthlyCents,
        budgetCents: agent?.budgetMonthlyCents,
      },
      draggable: true,
    });
    return x;
  }

  for (const root of roots) {
    place(root, 0);
    cursorX += 1; // gap between separate trees
  }

  return { nodes, edges };
}

const LEGEND = [
  { label: "Running", status: "running" },
  { label: "Active", status: "active" },
  { label: "Idle", status: "idle" },
  { label: "Paused", status: "paused" },
  { label: "Error", status: "error" },
];

export function Workflow({ companyId }: { companyId: string }) {
  const org = useAsync<OrgNode[]>(() => api.org(companyId), [companyId]);
  const agents = useAsync<Agent[]>(() => api.agents(companyId), [companyId]);

  const agentsById = useMemo(() => {
    const map = new Map<string, Agent>();
    for (const a of agents.data ?? []) map.set(a.id, a);
    return map;
  }, [agents.data]);

  const graph = useMemo(() => {
    if (!org.data || org.data.length === 0) return { nodes: [], edges: [] };
    return buildGraph(org.data, agentsById);
  }, [org.data, agentsById]);

  if (org.loading && !org.data) return <Loading label="Mapping the org…" />;

  if (!org.data || org.data.length === 0) {
    return (
      <Empty title="No org chart yet">
        Hire agents and set reporting lines in Paperclip to visualize the workflow here.
      </Empty>
    );
  }

  return (
    <div>
      <div className="flow-wrap">
        <ReactFlow
          nodes={graph.nodes}
          edges={graph.edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.25 }}
          proOptions={{ hideAttribution: true }}
          minZoom={0.2}
          maxZoom={1.6}
          nodesConnectable={false}
          edgesFocusable={false}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#1a1a26" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="legend">
        {LEGEND.map((item) => (
          <div className="legend__item" key={item.status}>
            <span
              className="stat__dot"
              style={{ background: agentStatusColor(item.status), width: 9, height: 9 }}
            />
            {item.label}
          </div>
        ))}
        <div className="legend__item" style={{ marginLeft: "auto" }}>
          {graph.nodes.length} agents · {graph.edges.length} reporting lines
        </div>
      </div>
    </div>
  );
}
