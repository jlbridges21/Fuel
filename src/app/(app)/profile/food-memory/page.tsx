"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, EmptyState, Input, PageHeader, Section, Select, Switch } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";

interface Item {
  id: string;
  category: string;
  value: string;
  status: "active" | "suggested";
}

const CATS = [
  ["brand", "Brand"],
  ["beverage", "Drink"],
  ["preparation", "Cooking"],
  ["portion", "Portion"],
  ["dietary", "Dietary"],
  ["other", "Other"],
] as const;

const EXAMPLES: Array<[string, string]> = [
  ["brand", "I always use light mayo and light salad dressing"],
  ["brand", "We use low-carb, high-fiber tortillas"],
  ["preparation", "I cook with olive oil spray, not butter"],
  ["dietary", "My coffee is black unless I say otherwise"],
];

export default function FoodMemoryPage() {
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["food-memory"], queryFn: () => api<{ items: Item[] }>("/api/food-memory") });
  const [value, setValue] = useState("");
  const [cat, setCat] = useState<string>("other");
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const enabled = me.data?.profile.preferences?.personalization !== false;
  const refresh = () => qc.invalidateQueries({ queryKey: ["food-memory"] });

  const add = async () => {
    if (value.trim().length < 2) return;
    try {
      await api("/api/food-memory", { method: "POST", json: { category: cat, value: value.trim() } });
      setValue("");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const items = q.data?.items ?? [];
  const suggested = items.filter((i) => i.status === "suggested");
  const active = items.filter((i) => i.status === "active");

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Food memory" back="/profile" />
      <div className="space-y-5 px-4">
        <Card className="flex items-start justify-between gap-3 p-4">
          <div>
            <div className="font-semibold">Personalize AI estimates</div>
            <div className="text-xs text-fg-muted">Relevant notes are shared with the AI when analyzing meals. Photos and descriptions always take priority.</div>
          </div>
          <Switch
            checked={enabled}
            label="Personalization"
            onChange={async (v) => {
              try {
                await api("/api/me", { method: "PATCH", json: { preferences: { personalization: v } } });
                qc.invalidateQueries({ queryKey: ["me"] });
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          />
        </Card>

        <Card className="flex items-start justify-between gap-3 p-4">
          <div>
            <div className="font-semibold">Learn from my corrections</div>
            <div className="text-xs text-fg-muted">
              When you correct the same kind of meal in the same direction twice or more, new estimates for it start from your corrected numbers. Each adjusted meal says so and can be undone.
            </div>
          </div>
          <Switch
            checked={me.data?.profile.preferences?.learnFromCorrections !== false}
            label="Learn from my corrections"
            onChange={async (v) => {
              try {
                await api("/api/me", { method: "PATCH", json: { preferences: { learnFromCorrections: v } } });
                qc.invalidateQueries({ queryKey: ["me"] });
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          />
        </Card>

        <Section title="Add a note">
          <Card className="space-y-2 p-4">
            <Input placeholder="e.g. “I always use light mayo and light salad dressing”" value={value} onChange={(e) => setValue(e.target.value)} maxLength={300} aria-label="Food memory note" />
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.filter(([, v]) => !items.some((i) => i.value.toLowerCase() === v.toLowerCase())).map(([c, v]) => (
                <button key={v} type="button" onClick={() => (setValue(v), setCat(c))} className="rounded-full bg-muted px-3 py-1.5 text-[13px]">
                  {v}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <Select value={cat} onChange={(e) => setCat(e.target.value)} className="flex-1" aria-label="Category">
                {CATS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
              <Button onClick={add} disabled={value.trim().length < 2}>
                Add
              </Button>
            </div>
          </Card>
        </Section>

        {suggested.length > 0 && (
          <Section title="Suggested — remember these?">
            <Card className="divide-y divide-line overflow-hidden">
              {suggested.map((i) => (
                <div key={i.id} className="flex items-center gap-2 px-4 py-3">
                  <span className="flex-1 text-sm">{i.value}</span>
                  <button aria-label="Remember" className="rounded-full bg-success/10 p-2 text-success" onClick={async () => (await api(`/api/food-memory/${i.id}`, { method: "PATCH", json: { status: "active" } }).catch((e) => toast.error(errorMessage(e))), refresh())}>
                    <Check className="h-4 w-4" />
                  </button>
                  <button aria-label="Dismiss" className="rounded-full bg-muted p-2" onClick={async () => (await api(`/api/food-memory/${i.id}`, { method: "DELETE" }).catch(() => undefined), refresh())}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </Card>
          </Section>
        )}

        <Section title="Remembered">
          {active.length === 0 ? (
            <EmptyState icon={<Brain className="h-7 w-7" />} title="Nothing yet" body="Add brands you buy, how you cook, or your usual coffee order." />
          ) : (
            <Card className="divide-y divide-line overflow-hidden">
              {active.map((i) => (
                <div key={i.id} className="flex items-center gap-2 px-4 py-3">
                  {editing?.id === i.id ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await api(`/api/food-memory/${i.id}`, { method: "PATCH", json: { value: editing.value } }).catch((err) => toast.error(errorMessage(err)));
                        setEditing(null);
                        refresh();
                      }}
                    >
                      <Input className="h-9" autoFocus value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} />
                      <Button size="sm" type="submit">
                        Save
                      </Button>
                    </form>
                  ) : (
                    <>
                      <div className="flex-1">
                        <div className="text-sm">{i.value}</div>
                        <div className="text-[11px] text-fg-subtle">{CATS.find((c) => c[0] === i.category)?.[1]}</div>
                      </div>
                      <button aria-label="Edit" className="rounded-full p-2 text-fg-subtle hover:bg-muted" onClick={() => setEditing({ id: i.id, value: i.value })}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button aria-label="Delete" className="rounded-full p-2 text-fg-subtle hover:bg-muted" onClick={async () => (await api(`/api/food-memory/${i.id}`, { method: "DELETE" }).catch(() => undefined), refresh())}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </Card>
          )}
        </Section>
      </div>
    </div>
  );
}
