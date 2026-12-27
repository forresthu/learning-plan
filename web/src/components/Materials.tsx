// Learning materials: web links and Google Drive files, for a task (linked materials) or a subject (its library).
import { useEffect, useRef, useState } from "react";
import { INLINE_IMAGE_TYPES, materialCreate } from "../../../shared/schemas";
import type { Material } from "../../../shared/types";
import { isDriveReauth } from "../lib/api";
import { loginUrl } from "../lib/auth";
import { canReadClipboard, imagesFromPaste, readClipboardImages } from "../lib/clipboard";
import { getDriveFolder, pickFromDrive, UploadCancelled, uploadToDrive } from "../lib/drive";
import {
  useCreateMaterial,
  useDeleteMaterial,
  useDriveConfig,
  useLinkMaterial,
  useMaterials,
  useUpdateMaterial,
} from "../lib/queries";
import { Button, ErrorText, Input } from "./ui";

type Panel = null | "link" | "library";

interface Upload {
  key: string;
  name: string;
  progress: number;
  error?: string;
  controller: AbortController;
}

export function materialIcon(m: Pick<Material, "kind" | "mime_type">): string {
  if (m.kind === "link") return "🔗";
  const t = m.mime_type ?? "";
  if (t === "application/pdf") return "📕";
  if (t.startsWith("image/")) return "🖼️";
  if (t.startsWith("video/")) return "🎬";
  if (t.startsWith("audio/")) return "🎧";
  if (t.includes("spreadsheet") || t.includes("excel") || t === "text/csv") return "📊";
  if (t.includes("presentation") || t.includes("powerpoint")) return "📽️";
  if (t === "application/vnd.google-apps.folder") return "📁";
  return "📄";
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** Whether notes can show it. */
const canInsert = (m: Material) => m.drive_file_id !== null && INLINE_IMAGE_TYPES.includes(m.mime_type ?? "");

function materialMeta(m: Material): string {
  if (m.kind === "link" && m.url) {
    try {
      return new URL(m.url).hostname.replace(/^www\./, "");
    } catch {
      return m.url;
    }
  }
  return ["Google Drive", m.size_bytes != null ? formatBytes(m.size_bytes) : null].filter(Boolean).join(" · ");
}

function ReconnectDrive() {
  return (
    <div role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
      Google Drive access needs to be granted again.{" "}
      <a className="font-medium underline" href={`${loginUrl()}&consent=1`}>
        Reconnect Google Drive
      </a>
    </div>
  );
}

/**
 * With `taskId`: materials linked to that task (adding one also links it).
 * Without: the whole library of the subject.
 */
export default function Materials({
  subjectId,
  taskId,
  readOnly = false,
  onInsertImage,
  onUploadStatus,
}: {
  subjectId: string;
  taskId?: string;
  readOnly?: boolean;
  /** Puts an image in the task's notes. */
  onInsertImage?: (m: Material) => void;
  /** Uploads in progress or failed, in a few words, for when this list is covered by full-screen notes. */
  onUploadStatus?: (status: string | null) => void;
}) {
  const listQ = useMaterials(taskId ? { task: taskId } : { subject: subjectId });
  const libraryQ = useMaterials({ subject: subjectId }, Boolean(taskId));
  const { data: driveConfig } = useDriveConfig();
  const create = useCreateMaterial();
  const link = useLinkMaterial();
  const fileInput = useRef<HTMLInputElement>(null);

  const [panel, setPanel] = useState<Panel>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState<unknown>(null);

  const materials = listQ.data ?? [];
  const linkedIds = new Set(materials.map((m) => m.id));
  const unlinked = (libraryQ.data ?? []).filter((m) => !linkedIds.has(m.id));
  const reauth = isDriveReauth(error);

  const uploadStatus =
    error || uploads.some((u) => u.error)
      ? "Something went wrong in Materials. Exit full screen for details."
      : uploads.length > 0
        ? `Uploading ${uploads.length === 1 ? uploads[0].name : `${uploads.length} files`}…`
        : null;
  useEffect(() => onUploadStatus?.(uploadStatus), [onUploadStatus, uploadStatus]);

  function patchUpload(key: string, patch: Partial<Upload>) {
    setUploads((us) => us.map((u) => (u.key === key ? { ...u, ...patch } : u)));
  }

  async function uploadFiles(files: File[], intoNotes = false) {
    if (files.length === 0) return;
    setError(null);
    const batch: Upload[] = files.map((f) => ({
      key: `${Date.now()}-${Math.random()}`,
      name: f.name,
      progress: 0,
      controller: new AbortController(),
    }));
    setUploads((us) => [...us, ...batch]);
    let folderId: string;
    try {
      folderId = await getDriveFolder(subjectId);
    } catch (e) {
      setError(e);
      setUploads((us) => us.filter((u) => !batch.includes(u)));
      return;
    }
    // One at a time: kinder to a phone connection, and progress is easier to follow.
    for (const [i, file] of files.entries()) {
      const u = batch[i];
      if (u.controller.signal.aborted) continue;
      try {
        const f = await uploadToDrive(file, folderId, (p) => patchUpload(u.key, { progress: p }), u.controller.signal);
        const m = await create.mutateAsync({ kind: "drive_file", drive_file_id: f.id, subject_id: subjectId, task_id: taskId });
        if (intoNotes && canInsert(m)) onInsertImage?.(m);
        setUploads((us) => us.filter((x) => x.key !== u.key));
      } catch (e) {
        if (e instanceof UploadCancelled) {
          setUploads((us) => us.filter((x) => x.key !== u.key));
        } else if (isDriveReauth(e)) {
          setError(e);
          setUploads((us) => us.filter((x) => x.key !== u.key));
        } else {
          patchUpload(u.key, { error: e instanceof Error ? e.message : "Upload failed" });
        }
      }
    }
  }

  // Ctrl+V anywhere in an open task adds the image to its materials, and to the notes if that's where it was pasted. Only for tasks: the subject's library can be on
  // the page behind the task, and one paste must not upload twice.
  const canPaste = Boolean(taskId) && !readOnly;
  useEffect(() => {
    if (!canPaste) return;
    const onPaste = (e: ClipboardEvent) => {
      const images = imagesFromPaste(e);
      if (images.length === 0) return;
      e.preventDefault();
      void uploadFiles(images, e.target instanceof HTMLTextAreaElement);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  async function pasteImage() {
    setError(null);
    try {
      await uploadFiles(await readClipboardImages());
    } catch (e) {
      setError(e);
    }
  }

  async function pick() {
    if (!driveConfig) return;
    setError(null);
    try {
      const ids = await pickFromDrive(driveConfig);
      for (const id of ids) {
        await create.mutateAsync({ kind: "drive_file", drive_file_id: id, subject_id: subjectId, task_id: taskId });
      }
    } catch (e) {
      setError(e);
    }
  }

  return (
    <div>
      {reauth ? <ReconnectDrive /> : <ErrorText error={error ?? link.error} />}

      {listQ.isLoading ? (
        <p className="py-2 text-sm text-slate-500">Loading…</p>
      ) : materials.length === 0 && uploads.length === 0 ? (
        <p className="py-2 text-sm text-slate-500">{taskId ? "No materials linked yet." : "No materials yet."}</p>
      ) : (
        <ul className="mb-2 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {materials.map((m) => (
            <MaterialRow
              key={m.id}
              material={m}
              taskId={taskId}
              readOnly={readOnly}
              onUnlink={taskId ? () => link.mutate({ taskId, materialId: m.id, link: false }) : undefined}
              onInsert={onInsertImage && canInsert(m) ? () => onInsertImage(m) : undefined}
              onError={setError}
            />
          ))}
          {uploads.map((u) => (
            <li key={u.key} className="flex items-center gap-3 px-3 py-2">
              <span aria-hidden>⏫</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-slate-800">{u.name}</p>
                {u.error ? (
                  <p className="text-xs text-red-600">{u.error}</p>
                ) : (
                  <div
                    className="mt-1 h-1.5 w-full rounded-full bg-slate-100"
                    role="progressbar"
                    aria-label={`Uploading ${u.name}`}
                    aria-valuenow={Math.round(u.progress * 100)}
                  >
                    <div className="h-full rounded-full bg-indigo-500 transition-[width]" style={{ width: `${u.progress * 100}%` }} />
                  </div>
                )}
              </div>
              <button
                type="button"
                className="text-xs text-slate-500 hover:text-slate-800"
                onClick={() => (u.error ? setUploads((us) => us.filter((x) => x.key !== u.key)) : u.controller.abort())}
              >
                {u.error ? "Dismiss" : "Cancel"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button className="px-3 py-1.5" onClick={() => setPanel(panel === "link" ? null : "link")} aria-expanded={panel === "link"}>
              🔗 Add link
            </Button>
            <Button className="px-3 py-1.5" onClick={() => fileInput.current?.click()}>
              ⏫ Upload
            </Button>
            {canPaste && canReadClipboard() && (
              <Button className="px-3 py-1.5" onClick={() => void pasteImage()} title="Or press Ctrl+V (⌘V on a Mac) anywhere in the task">
                📋 Paste image
              </Button>
            )}
            {driveConfig?.picker && (
              <Button className="px-3 py-1.5" onClick={() => void pick()} disabled={create.isPending}>
                From Drive
              </Button>
            )}
            {taskId && unlinked.length > 0 && (
              <Button
                className="px-3 py-1.5"
                onClick={() => setPanel(panel === "library" ? null : "library")}
                aria-expanded={panel === "library"}
              >
                From subject
              </Button>
            )}
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                void uploadFiles(files);
              }}
            />
          </div>

          {panel === "link" && <AddLinkForm subjectId={subjectId} taskId={taskId} onDone={() => setPanel(null)} />}

          {panel === "library" && taskId && (
            <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-lg border border-dashed border-slate-300">
              {unlinked.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50"
                    onClick={() => link.mutate({ taskId, materialId: m.id, link: true }, { onSuccess: () => unlinked.length <= 1 && setPanel(null) })}
                  >
                    <span aria-hidden>{materialIcon(m)}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{m.title}</span>
                    <span className="text-xs font-medium text-indigo-600">Link</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function AddLinkForm({ subjectId, taskId, onDone }: { subjectId: string; taskId?: string; onDone: () => void }) {
  const create = useCreateMaterial();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [urlError, setUrlError] = useState<string>();

  async function submit() {
    let value = url.trim();
    if (value && !/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
    const input = { kind: "link" as const, url: value, title: title.trim() || undefined, subject_id: subjectId, task_id: taskId };
    const parsed = materialCreate.safeParse(input);
    if (!parsed.success) {
      setUrlError(parsed.error.issues[0]?.message);
      return;
    }
    setUrlError(undefined);
    await create.mutateAsync(input);
    onDone();
  }

  return (
    // Not a <form>: it may be rendered inside the task's <form>, and forms can't nest.
    <div
      className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault(); // don't submit the surrounding task form
          void submit().catch(() => undefined);
        }
      }}
    >
      <ErrorText error={create.error} />
      <Input
        type="url"
        inputMode="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://…"
        aria-label="Link address"
        autoFocus
      />
      {urlError && <p className="mt-1 text-xs text-red-600">{urlError}</p>}
      <Input
        className="mt-2"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title (optional)"
        aria-label="Link title"
        maxLength={200}
      />
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="ghost" className="px-3 py-1.5" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" className="px-3 py-1.5" disabled={create.isPending} onClick={() => void submit().catch(() => undefined)}>
          {create.isPending ? "Adding…" : "Add link"}
        </Button>
      </div>
    </div>
  );
}

function MaterialRow({
  material: m,
  taskId,
  readOnly,
  onUnlink,
  onInsert,
  onError,
}: {
  material: Material;
  taskId?: string;
  readOnly: boolean;
  onUnlink?: () => void;
  onInsert?: () => void;
  onError: (e: unknown) => void;
}) {
  const update = useUpdateMaterial();
  const remove = useDeleteMaterial();
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(m.title);
  const [confirming, setConfirming] = useState(false);

  function saveTitle() {
    const t = title.trim();
    if (!t || t === m.title) {
      setTitle(m.title);
      setRenaming(false);
      return;
    }
    update.mutate({ id: m.id, title: t }, { onSuccess: () => setRenaming(false), onError });
  }

  function doDelete(trashFile: boolean) {
    remove.mutate({ id: m.id, trashFile }, { onError, onSettled: () => setConfirming(false) });
  }

  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-3">
        <span aria-hidden className="text-lg">
          {materialIcon(m)}
        </span>
        <div className="min-w-0 flex-1">
          {renaming ? (
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  saveTitle();
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setTitle(m.title);
                  setRenaming(false);
                }
              }}
              aria-label="Material title"
              maxLength={200}
              autoFocus
              className="py-1"
            />
          ) : m.url ? (
            <a href={m.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-medium text-indigo-700 hover:underline">
              {m.title}
            </a>
          ) : (
            <p className="truncate text-sm font-medium">{m.title}</p>
          )}
          <p className="truncate text-xs text-slate-500">
            {materialMeta(m)}
            {!taskId && m.task_count > 0 && ` · ${m.task_count} task${m.task_count === 1 ? "" : "s"}`}
          </p>
        </div>
        {!readOnly && !renaming && !confirming && (
          <div className="flex shrink-0 items-center">
            {onInsert && (
              <button
                type="button"
                title="Show this image in the notes"
                aria-label={`Add ${m.title} to notes`}
                className="rounded px-2 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                onClick={onInsert}
              >
                Add to notes
              </button>
            )}
            <button
              type="button"
              title="Rename"
              aria-label={`Rename ${m.title}`}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              onClick={() => setRenaming(true)}
            >
              ✎
            </button>
            <button
              type="button"
              title={onUnlink ? "Remove from this task" : "Delete"}
              aria-label={onUnlink ? `Remove ${m.title} from this task` : `Delete ${m.title}`}
              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
              onClick={() => (onUnlink ? onUnlink() : setConfirming(true))}
            >
              ✕
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <div className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-800">
          <p className="mb-2">
            Delete "{m.title}"{m.task_count > 0 ? ` and unlink it from ${m.task_count} task${m.task_count === 1 ? "" : "s"}` : ""}?
          </p>
          <div className="flex flex-wrap gap-2">
            {m.drive_file_id ? (
              <>
                <Button variant="secondary" className="px-3 py-1.5" disabled={remove.isPending} onClick={() => doDelete(false)}>
                  Remove from app
                </Button>
                <Button variant="danger" className="bg-white px-3 py-1.5" disabled={remove.isPending} onClick={() => doDelete(true)}>
                  Also move file to Drive trash
                </Button>
              </>
            ) : (
              <Button variant="danger" className="bg-white px-3 py-1.5" disabled={remove.isPending} onClick={() => doDelete(false)}>
                Delete
              </Button>
            )}
            <Button variant="ghost" className="px-3 py-1.5" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
