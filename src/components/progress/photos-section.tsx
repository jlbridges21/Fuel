"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Columns2, Lock, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, Segmented, Spinner } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { compressImage, removeUploads, uploadImage } from "@/lib/client/image";
import { prettyDate, todayIn } from "@/lib/dates";

interface Photo {
  id: string;
  url: string | null;
  view: "front" | "side" | "back" | "other";
  taken_on: string;
  note: string | null;
}

/** Private progress photos: never sent to AI, never auto-deleted. */
export function PhotosSection() {
  const qc = useQueryClient();
  const me = useMe();
  const q = useQuery({ queryKey: ["progress-photos"], queryFn: () => api<{ photos: Photo[] }>("/api/progress-photos") });
  const input = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<Photo["view"]>("front");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [viewer, setViewer] = useState<Photo | null>(null);
  const [compare, setCompare] = useState<Photo[]>([]);
  const [comparing, setComparing] = useState(false);

  const upload = async (file: File) => {
    setBusy(true);
    let path: string | null = null;
    try {
      const blob = await compressImage(file, "progress");
      path = await uploadImage(blob, "progress-photos");
      await api("/api/progress-photos", { method: "POST", json: { path, view, taken_on: date || todayIn(me.data?.profile.timezone ?? "UTC"), bytes: blob.size } });
      qc.invalidateQueries({ queryKey: ["progress-photos"] });
      setOpen(false);
    } catch (e) {
      if (path) void removeUploads([path], "progress-photos");
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const photos = q.data?.photos ?? [];
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-bold">
          <Camera className="h-5 w-5 text-primary" /> Progress photos
        </h2>
        <div className="flex gap-2">
          {photos.length >= 2 && (
            <Button size="sm" variant="secondary" onClick={() => (setComparing((c) => !c), setCompare([]))}>
              <Columns2 className="h-4 w-4" /> {comparing ? "Cancel" : "Compare"}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Add
          </Button>
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
        <Lock className="h-3 w-3" /> Private to you. Never analyzed by AI.
      </p>
      {comparing && <p className="text-sm text-primary">Select two photos to compare.</p>}
      {q.isLoading ? (
        <Spinner />
      ) : photos.length === 0 ? (
        <p className="text-sm text-fg-muted">Optional — add front, side or back photos to see changes over time.</p>
      ) : (
        <div className="keep-columns grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                if (!comparing) return setViewer(p);
                setCompare((c) => (c.find((x) => x.id === p.id) ? c.filter((x) => x.id !== p.id) : [...c, p].slice(-2)));
              }}
              className={`relative aspect-[3/4] overflow-hidden rounded-xl bg-muted ${compare.find((c) => c.id === p.id) ? "ring-4 ring-primary" : ""}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL */}
              {p.url ? <img src={p.url} alt={`${p.view} ${p.taken_on}`} className="h-full w-full object-cover" loading="lazy" /> : null}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 px-1.5 py-1 text-left text-[10px] font-medium capitalize text-white">
                {p.view} · {p.taken_on}
              </span>
            </button>
          ))}
        </div>
      )}

      <Sheet open={open} onOpenChange={setOpen} title="Add progress photo">
        <div className="space-y-3">
          <Segmented size="sm" value={view} onChange={setView} options={[{ value: "front", label: "Front" }, { value: "side", label: "Side" }, { value: "back", label: "Back" }, { value: "other", label: "Other" }]} />
          <Field label="Date" htmlFor="pp-d">
            <Input id="pp-d" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Button className="w-full" loading={busy} onClick={() => input.current?.click()}>
            Choose or take photo
          </Button>
          <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </div>
      </Sheet>

      <Sheet open={Boolean(viewer)} onOpenChange={(o) => !o && setViewer(null)} title={viewer ? `${viewer.view} · ${prettyDate(viewer.taken_on)}` : ""}>
        {viewer && (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {viewer.url && <img src={viewer.url} alt="Progress" className="w-full rounded-2xl" />}
            <Button
              variant="ghost"
              className="w-full text-danger"
              onClick={async () => {
                try {
                  await api(`/api/progress-photos/${viewer.id}`, { method: "DELETE" });
                  qc.invalidateQueries({ queryKey: ["progress-photos"] });
                  setViewer(null);
                  toast.success("Photo permanently deleted");
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete permanently
            </Button>
          </div>
        )}
      </Sheet>

      <Sheet open={compare.length === 2} onOpenChange={(o) => !o && setCompare([])} title="Compare">
        <div className="keep-columns grid grid-cols-2 gap-2">
          {[...compare]
            .sort((a, b) => a.taken_on.localeCompare(b.taken_on))
            .map((p) => (
              <div key={p.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.url && <img src={p.url} alt="" className="aspect-[3/4] w-full rounded-xl object-cover" />}
                <div className="mt-1 text-center text-xs text-fg-muted">{prettyDate(p.taken_on)}</div>
              </div>
            ))}
        </div>
      </Sheet>
    </Card>
  );
}
