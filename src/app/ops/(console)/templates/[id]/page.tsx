"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Monitor, Plus, Send, Smartphone, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useOpsQuery } from "@/components/ops/context";
import { ConfirmDialog, ErrorNote, NotConfigured, OpsPageHeader, OwnerOnly, Panel } from "@/components/ops/ui";
import { Button, Field, Input, Segmented, Select, Skeleton, Tag, Textarea } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { BLOCK_LABELS, MERGE_TAGS, newBlock, type Block, type BlockType, type TemplateCategory } from "@/lib/ops/messaging/blocks";

interface TemplateRow {
  id: string;
  name: string;
  category: TemplateCategory;
  subject: string;
  preheader: string | null;
  blocks: Block[];
  archived: boolean;
  seed_key: string | null;
  updated_at: string;
}

interface Draft {
  name: string;
  category: TemplateCategory;
  subject: string;
  preheader: string;
  blocks: Block[];
}

interface PreviewResult {
  subject: string;
  preheader: string;
  html: string;
  text: string;
  sample: boolean;
  userFound: boolean;
}

interface UserHit {
  id: string;
  email: string;
  display_name: string | null;
  plan: string | null;
}

export default function TemplateEditorPage() {
  const { id } = useParams<{ id: string }>();
  const q = useOpsQuery<{ template: TemplateRow }>(["template", id], `/api/ops/templates/${id}`);
  const cfg = useOpsQuery<{ config: { email: boolean; postalAddress: boolean } }>(["messages-config"], "/api/ops/messages/stats?range=today");
  return (
    <OwnerOnly what="the template editor">
      <Link href="/templates" className="mb-3 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Templates
      </Link>
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-[480px] w-full" />
          <Skeleton className="h-[480px] w-full" />
        </div>
      )}
      {q.data && <Editor key={`${q.data.template.id}:${q.data.template.updated_at}`} template={q.data.template} emailConfigured={cfg.data?.config.email ?? true} postalSet={cfg.data?.config.postalAddress ?? true} />}
    </OwnerOnly>
  );
}

function toDraft(t: TemplateRow): Draft {
  return { name: t.name, category: t.category, subject: t.subject, preheader: t.preheader ?? "", blocks: t.blocks ?? [] };
}

type FieldEl = HTMLInputElement | HTMLTextAreaElement;

function Editor({ template, emailConfigured, postalSet }: { template: TemplateRow; emailConfigured: boolean; postalSet: boolean }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => toDraft(template));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(toDraft(template)));
  const dirty = JSON.stringify(draft) !== saved;
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [width, setWidth] = useState<"desktop" | "mobile">("desktop");
  const [previewUser, setPreviewUser] = useState<UserHit | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const focused = useRef<{ key: string; el: FieldEl } | null>(null);

  // Live preview (debounced).
  const previewBody = useMemo(
    () => JSON.stringify({ subject: draft.subject, preheader: draft.preheader, category: draft.category, blocks: draft.blocks, user_id: previewUser?.id ?? null }),
    [draft.subject, draft.preheader, draft.category, draft.blocks, previewUser],
  );
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const r = await api<PreviewResult>("/api/ops/templates/preview", { method: "POST", body: previewBody, headers: { "Content-Type": "application/json" } });
        if (!cancelled) {
          setPreview(r);
          setPreviewError(null);
        }
      } catch (e) {
        if (!cancelled) setPreviewError(errorMessage(e));
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [previewBody]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const setBlock = (bid: string, patch: Partial<Block>) => setDraft((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === bid ? ({ ...b, ...patch } as Block) : b)) }));
  const move = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      const j = i + dir;
      if (j < 0 || j >= d.blocks.length) return d;
      const blocks = [...d.blocks];
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
      return { ...d, blocks };
    });
  const remove = (bid: string) => setDraft((d) => ({ ...d, blocks: d.blocks.filter((b) => b.id !== bid) }));
  const add = (type: BlockType) => setDraft((d) => ({ ...d, blocks: [...d.blocks, newBlock(type)] }));

  /** Value setter for a field key ("subject", "preheader", "<blockId>:<field>"). */
  function setFieldValue(key: string, value: string) {
    if (key === "subject" || key === "preheader") {
      setDraft((d) => ({ ...d, [key]: value }));
      return;
    }
    const [bid, field] = key.split(":");
    setBlock(bid, { [field]: value } as Partial<Block>);
  }

  function insertTag(tag: string) {
    const f = focused.current;
    const token = `{{${tag}}}`;
    if (!f || !document.body.contains(f.el)) {
      navigator.clipboard?.writeText(token).catch(() => undefined);
      toast.message(`Copied ${token}. Click into a text field to insert it directly.`);
      return;
    }
    const el = f.el;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + token + el.value.slice(end);
    setFieldValue(f.key, next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  /** Remember the last focused text field (fields carry data-field="<key>"). */
  const onFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const el = e.target as FieldEl;
    const key = el.dataset?.field;
    if (key) focused.current = { key, el };
  };

  async function save(): Promise<boolean> {
    setSaving(true);
    try {
      await api(`/api/ops/templates/${template.id}`, { method: "PATCH", json: { ...draft, preheader: draft.preheader || null } });
      setSaved(JSON.stringify(draft));
      await qc.invalidateQueries({ queryKey: ["ops", "templates"] });
      toast.success("Template saved");
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    if (dirty && !(await save())) return;
    setSending(true);
    try {
      const r = await api<{ to: string }>("/api/ops/templates/test-send", { method: "POST", json: { template_id: template.id } });
      toast.success(`Test sent to ${r.to}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  async function setArchived(archived: boolean) {
    try {
      await api(`/api/ops/templates/${template.id}`, { method: "PATCH", json: { archived } });
      await qc.invalidateQueries({ queryKey: ["ops", "template", template.id] });
      await qc.invalidateQueries({ queryKey: ["ops", "templates"] });
      toast.success(archived ? "Template archived" : "Template restored");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setArchiveOpen(false);
    }
  }

  return (
    <div>
      <OpsPageHeader
        title={draft.name || "Untitled template"}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {template.archived && <Tag>Archived</Tag>}
            {template.seed_key && <Tag tone="success">Starter template</Tag>}
            {dirty ? <span className="text-warning">Unsaved changes</span> : <span>All changes saved</span>}
          </span>
        }
        actions={
          <>
            {template.archived ? (
              <Button size="sm" variant="outline" onClick={() => setArchived(false)}>
                Restore
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setArchiveOpen(true)}>
                <Trash2 className="h-4 w-4" aria-hidden /> Archive
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={sendTest} loading={sending} disabled={!emailConfigured} title={emailConfigured ? undefined : "Email isn't configured"}>
              <Send className="h-4 w-4" aria-hidden /> Send test to me
            </Button>
            <Button size="sm" onClick={save} loading={saving} disabled={!dirty}>
              Save
            </Button>
          </>
        }
      />
      {!emailConfigured && <NotConfigured what="sending email" env={["RESEND_API_KEY", "EMAIL_FROM"]}>Previews still work.</NotConfigured>}
      {!postalSet && draft.category === "marketing" && (
        <NotConfigured what="marketing footer address" env="COMPANY_POSTAL_ADDRESS">
          Previews and tests always show a placeholder; real marketing sends are blocked until it&apos;s set.
        </NotConfigured>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4" onFocusCapture={onFocusCapture}>
          <Panel title="Details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="tpl-name">
                <Input id="tpl-name" value={draft.name} maxLength={120} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
              </Field>
              <Field label="Type" htmlFor="tpl-category" hint={draft.category === "marketing" ? "Respects unsubscribes and frequency caps." : "Account/billing notices only. No unsubscribe link."}>
                <Select id="tpl-category" value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value as TemplateCategory }))}>
                  <option value="marketing">Marketing</option>
                  <option value="transactional">Transactional</option>
                </Select>
              </Field>
              <Field label="Subject" htmlFor="tpl-subject" className="sm:col-span-2">
                <Input id="tpl-subject" value={draft.subject} maxLength={200} onChange={(e) => setFieldValue("subject", e.target.value)} data-field="subject" />
              </Field>
              <Field label="Preheader" htmlFor="tpl-preheader" hint="The grey preview line after the subject in most inboxes." className="sm:col-span-2">
                <Input id="tpl-preheader" value={draft.preheader} maxLength={200} onChange={(e) => setFieldValue("preheader", e.target.value)} data-field="preheader" />
              </Field>
            </div>
          </Panel>

          <Panel
            title="Content"
            description="Click into a text field, then pick a merge tag to insert it. Use {{tag|fallback}} for a default."
            actions={
              <Select aria-label="Insert merge tag" value="" onChange={(e) => e.target.value && insertTag(e.target.value)} className="h-9 w-48 text-sm">
                <option value="">Insert merge tag…</option>
                {MERGE_TAGS.map((t) => (
                  <option key={t.tag} value={t.tag}>
                    {t.label} — {`{{${t.tag}}}`}
                  </option>
                ))}
              </Select>
            }
          >
            <ol className="space-y-3">
              {draft.blocks.map((b, i) => (
                <li key={b.id} className="rounded-xl border border-line bg-bg p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{BLOCK_LABELS[b.type]}</span>
                    <div className="flex items-center gap-1">
                      <IconBtn label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Move down" onClick={() => move(i, 1)} disabled={i === draft.blocks.length - 1}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Remove block" onClick={() => remove(b.id)}>
                        <X className="h-3.5 w-3.5" />
                      </IconBtn>
                    </div>
                  </div>
                  <BlockFields block={b} setBlock={setBlock} setFieldValue={setFieldValue} />
                </li>
              ))}
            </ol>
            {!draft.blocks.length && <p className="py-4 text-center text-sm text-fg-muted">No content yet. Add a block below.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {(Object.keys(BLOCK_LABELS) as BlockType[]).map((t) => (
                <Button key={t} size="sm" variant="outline" onClick={() => add(t)} disabled={draft.blocks.length >= 60}>
                  <Plus className="h-3.5 w-3.5" aria-hidden /> {BLOCK_LABELS[t]}
                </Button>
              ))}
            </div>
          </Panel>
        </div>

        <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
          <Panel
            title="Preview"
            description={preview ? (preview.sample ? "Sample values (Sam, 12 scans used)." : preview.userFound ? `As ${previewUser?.email}` : "User not found — showing fallbacks.") : "Rendering…"}
            actions={
              <Segmented
                size="sm"
                value={width}
                onChange={setWidth}
                options={[
                  { value: "desktop", label: <Monitor className="h-4 w-4" aria-label="Desktop width" /> },
                  { value: "mobile", label: <Smartphone className="h-4 w-4" aria-label="Mobile width" /> },
                ]}
              />
            }
          >
            <UserPicker value={previewUser} onChange={setPreviewUser} />
            {preview && (
              <div className="mb-3 mt-3 rounded-xl border border-line bg-bg p-3 text-sm">
                <div className="font-semibold">{preview.subject || "(no subject)"}</div>
                <div className="truncate text-xs text-fg-muted">{preview.preheader || "No preheader"}</div>
              </div>
            )}
            {previewError && <ErrorNote error={new Error(previewError)} />}
            <div className="flex justify-center overflow-x-auto rounded-xl bg-muted p-2">
              {preview ? (
                <iframe
                  title="Email preview"
                  srcDoc={preview.html}
                  sandbox=""
                  className="h-[640px] rounded-lg border border-line bg-white transition-[width]"
                  style={{ width: width === "desktop" ? 640 : 375, maxWidth: "100%" }}
                />
              ) : (
                <Skeleton className="h-[640px] w-full" />
              )}
            </div>
          </Panel>
        </div>
      </div>

      <ConfirmDialog
        open={archiveOpen}
        title="Archive this template?"
        body="Flows that still use it will skip this email (logged as “template missing”). You can restore it later."
        confirmLabel="Archive"
        danger
        onConfirm={() => setArchived(true)}
        onClose={() => setArchiveOpen(false)}
      />
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="rounded-lg p-1.5 text-fg-muted hover:bg-muted hover:text-fg disabled:opacity-30">
      {children}
    </button>
  );
}

function BlockFields({
  block: b,
  setBlock,
  setFieldValue,
}: {
  block: Block;
  setBlock: (id: string, patch: Partial<Block>) => void;
  setFieldValue: (key: string, value: string) => void;
}) {
  const fid = (f: string) => `blk-${b.id}-${f}`;
  switch (b.type) {
    case "heading":
      return (
        <div className="flex gap-2">
          <Input aria-label="Heading text" value={b.text} maxLength={300} onChange={(e) => setFieldValue(`${b.id}:text`, e.target.value)} data-field={`${b.id}:text`} />
          <Select aria-label="Heading size" value={String(b.level ?? 1)} onChange={(e) => setBlock(b.id, { level: Number(e.target.value) as 1 | 2 })} className="w-28">
            <option value="1">Large</option>
            <option value="2">Small</option>
          </Select>
        </div>
      );
    case "paragraph":
      return <Textarea aria-label="Paragraph text" rows={4} value={b.text} maxLength={5000} onChange={(e) => setFieldValue(`${b.id}:text`, e.target.value)} data-field={`${b.id}:text`} />;
    case "button":
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Label" htmlFor={fid("label")}>
            <Input id={fid("label")} value={b.label} maxLength={80} onChange={(e) => setFieldValue(`${b.id}:label`, e.target.value)} data-field={`${b.id}:label`} />
          </Field>
          <Field label="Link" htmlFor={fid("url")} hint="https://…, {{app_url}} or {{download_url}}">
            <Input id={fid("url")} value={b.url} maxLength={1000} onChange={(e) => setFieldValue(`${b.id}:url`, e.target.value)} data-field={`${b.id}:url`} />
          </Field>
        </div>
      );
    case "image":
      return (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_100px]">
          <Field label="Image URL" htmlFor={fid("src")} hint="https:// or a path like /icons/mark.png">
            <Input id={fid("src")} value={b.src} maxLength={1000} onChange={(e) => setBlock(b.id, { src: e.target.value })} />
          </Field>
          <Field label="Alt text" htmlFor={fid("alt")}>
            <Input id={fid("alt")} value={b.alt} maxLength={300} onChange={(e) => setFieldValue(`${b.id}:alt`, e.target.value)} data-field={`${b.id}:alt`} />
          </Field>
          <Field label="Width (px)" htmlFor={fid("w")}>
            <Input
              id={fid("w")}
              type="number"
              min={40}
              max={600}
              value={b.width ?? ""}
              placeholder="auto"
              onChange={(e) => setBlock(b.id, { width: e.target.value ? Math.min(600, Math.max(40, Number(e.target.value))) : undefined })}
            />
          </Field>
        </div>
      );
    case "divider":
      return <p className="text-xs text-fg-muted">A thin line between sections.</p>;
    case "spacer":
      return (
        <label className="flex items-center gap-3 text-sm">
          <span className="text-fg-muted">Height</span>
          <input type="range" min={4} max={120} value={b.height} onChange={(e) => setBlock(b.id, { height: Number(e.target.value) })} aria-label="Spacer height" className="flex-1" />
          <span className="w-12 tabular-nums">{b.height}px</span>
        </label>
      );
  }
}

function UserPicker({ value, onChange }: { value: UserHit | null; onChange: (u: UserHit | null) => void }) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 300);
    return () => clearTimeout(t);
  }, [term]);
  const q = useOpsQuery<{ users: UserHit[] }>(["template-user-search", debounced], debounced.length >= 2 ? `/api/ops/templates/users?q=${encodeURIComponent(debounced)}` : null);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
        <span className="truncate">
          Previewing as <span className="font-medium">{value.display_name || value.email}</span> <span className="text-fg-muted">({value.email})</span>
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          Use sample
        </Button>
      </div>
    );
  }
  return (
    <div className="relative">
      <label htmlFor="tpl-preview-user" className="sr-only">
        Preview as user
      </label>
      <Input id="tpl-preview-user" placeholder="Preview as user… (search email or name)" value={term} onChange={(e) => setTerm(e.target.value)} autoComplete="off" />
      {debounced.length >= 2 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-line bg-card shadow-lg" role="listbox">
          {q.isLoading && <li className="px-3 py-2 text-sm text-fg-muted">Searching…</li>}
          {q.data?.users.length === 0 && <li className="px-3 py-2 text-sm text-fg-muted">No matching users.</li>}
          {q.data?.users.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  onChange(u);
                  setTerm("");
                }}
              >
                <span className="font-medium">{u.display_name || u.email}</span> <span className="text-fg-muted">{u.email}</span>
                {u.plan && <span className="ml-1 text-xs text-fg-subtle">· {u.plan}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
