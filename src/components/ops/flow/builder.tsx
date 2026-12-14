"use client";
import "@xyflow/react/dist/style.css";
import { useQueryClient } from "@tanstack/react-query";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
} from "@xyflow/react";
import { AlertTriangle, ArrowLeft, CheckCircle2, FlaskConical, History, Pause, Play, Save, Send, Settings2, SquareMousePointer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { ConfirmDialog, Tabs } from "@/components/ops/ui";
import { Button, Tag, cn } from "@/components/ui/primitives";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { NODE_TITLES } from "@/lib/ops/automations/describe";
import { DEFAULT_HANDLE, newId, outputHandles, type FlowEdge, type FlowGraph, type FlowNode, type FlowNodeType } from "@/lib/ops/automations/graph";
import type { FlowSettings } from "@/lib/ops/automations/settings";
import { validateFlow, type FlowProblem } from "@/lib/ops/automations/validate";
import type { DryRunResult } from "@/lib/ops/automations/walk";
import { EMPTY_GROUP } from "@/lib/ops/conditions";
import { fmtDate, fmtNum } from "@/lib/ops/format";
import { DryRunPanel } from "./dry-run-panel";
import { NodePanel, type PickerData } from "./node-panel";
import { FlowUiContext, NODE_TYPES_MAP, type FlowStats, type FlowUi, type RFNode } from "./nodes";
import { DRAG_MIME, Palette } from "./palette";
import { SettingsPanel } from "./settings-panel";
import { FlowStatusPill, type FlowStatus } from "./status";

export interface FlowDetail {
  flow: {
    id: string;
    name: string;
    description: string | null;
    status: FlowStatus;
    graph: FlowGraph;
    settings: FlowSettings;
    published_version_id: string | null;
    seed_key: string | null;
    updated_at: string;
  };
  published: { id: string; version: number; published_at: string } | null;
  unpublished_changes: boolean;
  versions: Array<{ id: string; version: number; graph: FlowGraph; settings: FlowSettings; published_at: string; published_by_email: string | null }>;
  stats: FlowStats & { totals?: Record<string, number> };
  problems: FlowProblem[];
  templates: PickerData["templates"];
  segments: PickerData["segments"];
}

type Tab = "step" | "settings" | "dryrun" | "history";

const toRf = (n: FlowNode): RFNode => ({ id: n.id, type: "flow", position: n.position, data: { node: n } });
const toRfEdge = (e: FlowEdge): Edge => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle ?? DEFAULT_HANDLE, target: e.target });

function toGraph(nodes: RFNode[], edges: Edge[]): FlowGraph {
  return {
    nodes: nodes.map((n) => ({ ...n.data.node, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } }) as FlowNode),
    edges: edges.map((e) => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle ?? DEFAULT_HANDLE, target: e.target })),
  };
}

function defaultNode(type: FlowNodeType, position: { x: number; y: number }): FlowNode {
  const id = newId(type === "send_email" ? "email" : type === "send_push" ? "push" : type);
  switch (type) {
    case "trigger":
      return { id, type, position, data: { kind: "signed_up" } };
    case "wait":
      return { id, type, position, data: { kind: "duration", amount: 1, unit: "days" } };
    case "branch":
      return { id, type, position, data: { branches: [{ id: newId("br"), label: "Branch 1", rule: EMPTY_GROUP }] } };
    case "send_email":
      return { id, type, position, data: { template_id: "" } };
    case "send_push":
      return { id, type, position, data: { title: "", body: "", url: "/", fallback_email_template_id: null, fallback_after_hours: null } };
    case "exit":
      return { id, type, position, data: {} };
  }
}

const canvasVars = {
  "--xy-background-color": "var(--bg)",
  "--xy-background-pattern-color": "var(--border)",
  "--xy-edge-stroke": "var(--text-subtle)",
  "--xy-edge-stroke-selected": "var(--primary)",
  "--xy-edge-label-background-color": "var(--card)",
  "--xy-edge-label-color": "var(--text-muted)",
  "--xy-connectionline-stroke": "var(--primary)",
  "--xy-controls-button-background-color": "var(--card)",
  "--xy-controls-button-background-color-hover": "var(--card-muted)",
  "--xy-controls-button-color": "var(--text)",
  "--xy-controls-button-border-color": "var(--border)",
  "--xy-minimap-background-color": "var(--card)",
  "--xy-minimap-node-background-color": "var(--card-muted)",
} as CSSProperties;

export function FlowBuilder(props: { detail: FlowDetail; onRefetch: () => void }) {
  return (
    <ReactFlowProvider>
      <BuilderInner {...props} />
    </ReactFlowProvider>
  );
}

function BuilderInner({ detail, onRefetch }: { detail: FlowDetail; onRefetch: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const rf = useReactFlow<RFNode, Edge>();
  const updateNodeInternals = useUpdateNodeInternals();
  const wrapper = useRef<HTMLDivElement>(null);
  const flowId = detail.flow.id;

  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>(detail.flow.graph.nodes.map(toRf));
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(detail.flow.graph.edges.map(toRfEdge));
  const [name, setName] = useState(detail.flow.name);
  const [description, setDescription] = useState(detail.flow.description ?? "");
  const [settings, setSettings] = useState<FlowSettings>(detail.flow.settings);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("settings");
  const [showProblems, setShowProblems] = useState(false);
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"activate" | "archive" | "delete" | null>(null);

  const graph = useMemo(() => toGraph(nodes, edges), [nodes, edges]);
  const snapshot = JSON.stringify({ graph, settings, name: name.trim(), description: description.trim() });
  const [saved, setSaved] = useState(() =>
    JSON.stringify({ graph: toGraph(detail.flow.graph.nodes.map(toRf), detail.flow.graph.edges.map(toRfEdge)), settings: detail.flow.settings, name: detail.flow.name.trim(), description: (detail.flow.description ?? "").trim() }),
  );
  const dirty = snapshot !== saved;

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const pickers: PickerData = useMemo(() => ({ templates: detail.templates, segments: detail.segments }), [detail.templates, detail.segments]);
  const names = useMemo(
    () => ({ templates: Object.fromEntries(detail.templates.map((t) => [t.id, t.name])), segments: Object.fromEntries(detail.segments.map((s) => [s.id, s.name])) }),
    [detail.templates, detail.segments],
  );
  const problems = useMemo(
    () => validateFlow(graph, settings, { templateIds: new Set(detail.templates.map((t) => t.id)), segmentIds: new Set(detail.segments.map((s) => s.id)) }),
    [graph, settings, detail.templates, detail.segments],
  );
  const problemsByNode = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const p of problems) if (p.nodeId) (out[p.nodeId] ??= []).push(p.message);
    return out;
  }, [problems]);
  const generalProblems = problems.filter((p) => !p.nodeId).map((p) => p.message);

  const ui: FlowUi = useMemo(
    () => ({ names, stats: detail.stats ?? null, problems: showProblems ? problemsByNode : {}, highlight: dryRun ? new Set(dryRun.nodeIds) : null }),
    [names, detail.stats, showProblems, problemsByNode, dryRun],
  );

  // Edge labels (branch / wait outcomes) and the dry-run highlight.
  const displayEdges = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n.data.node]));
    const lit = dryRun ? new Set(dryRun.edgeIds) : null;
    return edges.map((e) => {
      const src = byId.get(e.source);
      const hs = src ? outputHandles(src) : [];
      const label = hs.length > 1 ? hs.find((h) => h.id === (e.sourceHandle ?? DEFAULT_HANDLE))?.label : undefined;
      const on = lit?.has(e.id);
      return {
        ...e,
        label,
        animated: !!on,
        markerEnd: { type: MarkerType.ArrowClosed, color: on ? "var(--primary)" : "var(--text-subtle)" },
        style: on ? { stroke: "var(--primary)", strokeWidth: 3 } : lit ? { opacity: 0.35 } : undefined,
      };
    });
  }, [edges, nodes, dryRun]);

  const selected = nodes.find((n) => n.id === selectedId)?.data.node ?? null;
  const hasTrigger = nodes.some((n) => n.data.node.type === "trigger");

  const updateNode = useCallback(
    (next: FlowNode) => {
      setNodes((ns) => ns.map((n) => (n.id === next.id ? { ...n, data: { node: next } } : n)));
      // Drop connections from outputs that no longer exist (e.g. wait type changed).
      const valid = new Set(outputHandles(next).map((h) => h.id));
      setEdges((es) => es.filter((e) => e.source !== next.id || valid.has(e.sourceHandle ?? DEFAULT_HANDLE)));
      requestAnimationFrame(() => updateNodeInternals(next.id));
    },
    [setNodes, setEdges, updateNodeInternals],
  );

  const deleteNode = useCallback(
    (id: string) => {
      setNodes((ns) => ns.filter((n) => n.id !== id));
      setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
      setSelectedId(null);
      setTab("settings");
    },
    [setNodes, setEdges],
  );

  const addNode = useCallback(
    (type: FlowNodeType, at?: { x: number; y: number }) => {
      let position = at;
      let link: { source: string; handle: string } | null = null;
      if (!position) {
        const sel = nodes.find((n) => n.id === selectedId);
        const free = sel ? outputHandles(sel.data.node).find((h) => !edges.some((e) => e.source === sel.id && (e.sourceHandle ?? DEFAULT_HANDLE) === h.id)) : undefined;
        if (sel && free && type !== "trigger") {
          const idx = outputHandles(sel.data.node).findIndex((h) => h.id === free.id);
          position = { x: sel.position.x + (idx - (outputHandles(sel.data.node).length - 1) / 2) * 280, y: sel.position.y + 170 };
          link = { source: sel.id, handle: free.id };
        } else {
          const box = wrapper.current?.getBoundingClientRect();
          position = box ? rf.screenToFlowPosition({ x: box.left + box.width / 2 - 128, y: box.top + box.height / 3 }) : { x: 0, y: 0 };
        }
      }
      const node = defaultNode(type, position);
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...toRf(node), selected: true }]);
      if (link) setEdges((es) => [...es, { id: newId("e"), source: link!.source, sourceHandle: link!.handle, target: node.id }]);
      setSelectedId(node.id);
      setTab("step");
    },
    [nodes, edges, selectedId, rf, setNodes, setEdges],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const handle = c.sourceHandle ?? DEFAULT_HANDLE;
      setEdges((es) => [...es.filter((e) => !(e.source === c.source && (e.sourceHandle ?? DEFAULT_HANDLE) === handle)), { id: newId("e"), source: c.source, sourceHandle: handle, target: c.target }]);
    },
    [setEdges],
  );

  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      if (c.source === c.target) return false;
      const target = nodes.find((n) => n.id === c.target)?.data.node;
      return !!target && target.type !== "trigger";
    },
    [nodes],
  );

  // ---- Server actions -----------------------------------------------------------------
  const refresh = () => {
    onRefetch();
    qc.invalidateQueries({ queryKey: ["ops", "automations"] });
  };

  async function save(quiet = false): Promise<boolean> {
    if (!name.trim()) {
      toast.error("Give the flow a name.");
      setTab("settings");
      return false;
    }
    setBusy("save");
    try {
      await api(`/api/ops/automations/${flowId}`, { method: "PATCH", json: { name: name.trim(), description: description.trim() || null, graph, settings } });
      setSaved(snapshot);
      if (!quiet) toast.success("Draft saved");
      refresh();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  function validateNow() {
    setShowProblems(true);
    if (!problems.length) toast.success("No problems found. Ready to publish.");
    else {
      toast.error(`${problems.length} problem${problems.length === 1 ? "" : "s"} to fix`);
      const first = problems.find((p) => p.nodeId);
      if (first?.nodeId) {
        setSelectedId(first.nodeId);
        setTab("step");
      } else setTab("settings");
    }
  }

  async function publish() {
    setShowProblems(true);
    if (problems.length) return validateNow();
    if (dirty && !(await save(true))) return;
    setBusy("publish");
    try {
      const r = await api<{ version: { version: number }; status: FlowStatus }>(`/api/ops/automations/${flowId}/publish`, { method: "POST" });
      toast.success(`Published version ${r.version.version}${detail.flow.status === "active" ? " — new entrants use it now; people already in the flow finish their version." : "."}`);
      refresh();
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.data?.problems)) toast.error(`${(e.data!.problems as unknown[]).length} problem(s): fix them before publishing.`);
      else toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(status: "active" | "paused" | "archived") {
    setBusy("status");
    try {
      const r = await api<{ exited?: number }>(`/api/ops/automations/${flowId}/status`, { method: "POST", json: { status } });
      toast.success(status === "active" ? "Flow is live" : status === "paused" ? "Flow paused — people stay where they are" : `Archived${r.exited ? `; ${r.exited} people exited` : ""}`);
      setConfirm(null);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      await api(`/api/ops/automations/${flowId}`, { method: "DELETE" });
      toast.success("Flow deleted");
      setSaved(snapshot);
      qc.invalidateQueries({ queryKey: ["ops", "automations"] });
      router.push("/automations");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  function loadVersion(v: FlowDetail["versions"][number]) {
    setNodes(v.graph.nodes.map(toRf));
    setEdges(v.graph.edges.map(toRfEdge));
    setSettings(v.settings);
    setSelectedId(null);
    setDryRun(null);
    toast.success(`Loaded version ${v.version} into the editor. Save the draft to keep it.`);
    requestAnimationFrame(() => rf.fitView({ padding: 0.2 }));
  }

  const status = detail.flow.status;
  const totals = detail.stats?.totals ?? {};

  return (
    <FlowUiContext.Provider value={ui}>
      {/* Toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/automations" className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card hover:bg-muted" aria-label="Back to automations">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="mr-auto min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate font-display text-xl font-bold tracking-tight">{name || "Untitled flow"}</h1>
            <FlowStatusPill status={status} />
            {detail.published ? <Tag>v{detail.published.version} live</Tag> : <Tag tone="warning">never published</Tag>}
            {dirty ? <Tag tone="warning">unsaved changes</Tag> : detail.unpublished_changes && detail.published ? <Tag tone="primary">draft differs from v{detail.published.version}</Tag> : null}
          </div>
          <div className="mt-0.5 text-xs text-fg-muted">
            {fmtNum(totals.active ?? 0)} in the flow now · {fmtNum(totals.entered ?? 0)} entered · {fmtNum(totals.goal_met ?? 0)} reached the goal
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => save()} loading={busy === "save"} disabled={!dirty}>
          <Save className="h-4 w-4" aria-hidden /> Save draft
        </Button>
        <Button size="sm" variant="outline" onClick={validateNow}>
          <CheckCircle2 className="h-4 w-4" aria-hidden /> Validate
        </Button>
        <Button size="sm" variant="outline" onClick={publish} loading={busy === "publish"} disabled={status === "archived"}>
          <Send className="h-4 w-4" aria-hidden /> Publish
        </Button>
        {status === "active" ? (
          <Button size="sm" variant="secondary" onClick={() => setStatus("paused")} loading={busy === "status"}>
            <Pause className="h-4 w-4" aria-hidden /> Pause
          </Button>
        ) : (
          <Button size="sm" onClick={() => setConfirm("activate")} disabled={!detail.published || status === "archived"} title={detail.published ? undefined : "Publish first"}>
            <Play className="h-4 w-4" aria-hidden /> Activate
          </Button>
        )}
      </div>

      {showProblems && problems.length > 0 && (
        <div role="alert" className="mb-3 flex flex-wrap items-start gap-2 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">{problems.length} problem{problems.length === 1 ? "" : "s"} before this can be published.</span>{" "}
            {problems.slice(0, 4).map((p, i) => (
              <button
                key={i}
                type="button"
                className="mr-2 underline decoration-dotted"
                onClick={() => {
                  if (p.nodeId) {
                    setSelectedId(p.nodeId);
                    setTab("step");
                    const n = nodes.find((x) => x.id === p.nodeId);
                    if (n) rf.setCenter(n.position.x + 128, n.position.y + 50, { zoom: 1, duration: 300 });
                  } else setTab("settings");
                }}
              >
                {p.nodeId ? `${NODE_TITLES[nodes.find((x) => x.id === p.nodeId)?.data.node.type ?? "exit"]}: ` : ""}
                {p.message}
              </button>
            ))}
            {problems.length > 4 && <span className="text-fg-muted">and {problems.length - 4} more (red steps).</span>}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row">
        <aside className="shrink-0 lg:w-44" aria-label="Step palette">
          <Palette onAdd={(t) => addNode(t)} hasTrigger={hasTrigger} />
          <p className="mt-3 px-1 text-[11px] text-fg-subtle">Select a step first to add the next one under it, connected. Drag from a step&apos;s bottom dot to connect; select + Delete to remove.</p>
        </aside>

        <div
          ref={wrapper}
          className="relative h-[calc(100vh-15rem)] min-h-[520px] w-full shrink-0 overflow-hidden rounded-2xl border border-line lg:w-auto lg:flex-1 lg:shrink"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(DRAG_MIME)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
            }
          }}
          onDrop={(e) => {
            const type = e.dataTransfer.getData(DRAG_MIME) as FlowNodeType;
            if (!type) return;
            e.preventDefault();
            addNode(type, rf.screenToFlowPosition({ x: e.clientX - 128, y: e.clientY - 30 }));
          }}
        >
          <ReactFlow<RFNode, Edge>
            nodes={nodes}
            edges={displayEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            nodeTypes={NODE_TYPES_MAP}
            onNodeClick={(_, n) => {
              setSelectedId(n.id);
              setTab("step");
            }}
            onPaneClick={() => setSelectedId(null)}
            onNodesDelete={(ds) => {
              if (ds.some((d) => d.id === selectedId)) {
                setSelectedId(null);
                setTab("settings");
              }
            }}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.2}
            maxZoom={1.5}
            style={canvasVars}
            aria-label="Flow canvas"
          >
            <Background gap={20} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable className="!hidden md:!block" />
          </ReactFlow>
          {!nodes.length && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-fg-muted">
              <SquareMousePointer className="mr-2 h-4 w-4" aria-hidden /> Add a Trigger from the palette to start.
            </div>
          )}
        </div>

        <aside className="shrink-0 rounded-2xl border border-line bg-card p-4 lg:h-[calc(100vh-15rem)] lg:min-h-[520px] lg:w-[400px] lg:overflow-y-auto" aria-label="Inspector">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "step", label: "Step" },
              { value: "settings", label: <span className="inline-flex items-center gap-1"><Settings2 className="h-3.5 w-3.5" aria-hidden />Flow</span> },
              { value: "dryrun", label: <span className="inline-flex items-center gap-1"><FlaskConical className="h-3.5 w-3.5" aria-hidden />Dry run</span> },
              { value: "history", label: <span className="inline-flex items-center gap-1"><History className="h-3.5 w-3.5" aria-hidden />History</span> },
            ]}
          />
          {tab === "step" &&
            (selected ? (
              <NodePanel
                key={selected.id}
                node={selected}
                onChange={updateNode}
                onDelete={() => deleteNode(selected.id)}
                problems={showProblems ? (problemsByNode[selected.id] ?? []) : []}
                pickers={pickers}
                onBranchRemoved={(branchId) => setEdges((es) => es.filter((e) => !(e.source === selected.id && e.sourceHandle === branchId)))}
              />
            ) : (
              <p className="text-sm text-fg-muted">Select a step on the canvas to edit it.</p>
            ))}
          {tab === "settings" && (
            <div className="space-y-6">
              <SettingsPanel
                name={name}
                description={description}
                settings={settings}
                onName={setName}
                onDescription={setDescription}
                onChange={setSettings}
                pickers={pickers}
                problems={showProblems ? generalProblems : []}
              />
              <div className="space-y-2 border-t border-line pt-4">
                <div className="text-sm font-medium">Danger zone</div>
                {detail.published ? (
                  <Button size="sm" variant="outline" disabled={status === "archived"} onClick={() => setConfirm("archive")}>
                    Archive flow
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" className="text-danger" onClick={() => setConfirm("delete")}>
                    Delete draft
                  </Button>
                )}
                {status === "archived" && (
                  <Button size="sm" variant="ghost" onClick={() => setStatus("paused")}>
                    Unarchive (as paused)
                  </Button>
                )}
              </div>
            </div>
          )}
          {tab === "dryrun" && (
            <DryRunPanel
              flowId={flowId}
              canEnroll={status === "active" && !!detail.published}
              hasPublished={!!detail.published}
              hasUnsavedChanges={dirty}
              onResult={setDryRun}
              onSelectNode={(id) => {
                const n = nodes.find((x) => x.id === id);
                if (n) rf.setCenter(n.position.x + 128, n.position.y + 50, { zoom: 1, duration: 300 });
              }}
            />
          )}
          {tab === "history" && (
            <div className="space-y-2">
              <p className="text-xs text-fg-muted">Each publish is an immutable version. People already in the flow finish on the version they started. Load an old version to edit or re-publish it.</p>
              {!detail.versions.length && <p className="text-sm text-fg-muted">Not published yet.</p>}
              <ul className="space-y-2">
                {detail.versions.map((v) => (
                  <li key={v.id} className={cn("flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2", v.id === detail.flow.published_version_id && "border-primary/50 bg-primary-soft/30")}>
                    <div className="min-w-0 text-sm">
                      <div className="font-medium">
                        Version {v.version} {v.id === detail.flow.published_version_id && <Tag tone="primary">live</Tag>}
                      </div>
                      <div className="truncate text-xs text-fg-muted">
                        {fmtDate(v.published_at, true)}
                        {v.published_by_email ? ` · ${v.published_by_email}` : " · seeded"} · {v.graph.nodes.length} steps
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => loadVersion(v)}>
                      Load
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirm === "activate"}
        title="Activate this flow?"
        body={
          <>
            This flow will start sending to real users. It runs published version v{detail.published?.version}
            {dirty || detail.unpublished_changes ? " — your newer draft edits are NOT live until you publish them." : "."}
          </>
        }
        confirmLabel="Activate"
        loading={busy === "status"}
        onConfirm={() => setStatus("active")}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "archive"}
        title="Archive this flow?"
        body="It stops for good: everyone currently in it exits and no one new enters. You can unarchive it later as paused."
        confirmLabel="Archive"
        danger
        loading={busy === "status"}
        onConfirm={() => setStatus("archived")}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        title="Delete this draft?"
        body="It has never been published, so nothing else references it. This can't be undone."
        confirmLabel="Delete"
        danger
        loading={busy === "delete"}
        onConfirm={remove}
        onClose={() => setConfirm(null)}
      />
    </FlowUiContext.Provider>
  );
}
