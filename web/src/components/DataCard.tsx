import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BackupStatus } from "../../../shared/types";
import { api, isDriveReauth } from "../lib/api";
import { loginUrl } from "../lib/auth";
import { Button, ErrorText } from "./ui";

function when(iso: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

/** Settings → Your data: export downloads and Google Drive backups. */
export default function DataCard() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["backup"], queryFn: () => api<BackupStatus>("/api/backup") });
  const backupNow = useMutation({
    mutationFn: () => api<BackupStatus>("/api/backup", { method: "POST" }),
    onSuccess: (s) => qc.setQueryData(["backup"], s),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api<BackupStatus>("/api/backup", { method: "PATCH", json: { enabled } }),
    onSuccess: (s) => qc.setQueryData(["backup"], s),
  });
  const s = status.data;
  const reauth = isDriveReauth(backupNow.error) || (!backupNow.isSuccess && s?.needs_reconnect);

  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-1 font-medium">Your data</h2>
      <p className="mb-3 text-sm text-slate-500">Download everything, or keep automatic copies in your Google Drive.</p>

      <div className="mb-4 flex flex-wrap gap-2">
        <a href="/api/export?format=json" download className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
          ⬇ Export all (JSON)
        </a>
        <a href="/api/export?format=csv" download className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
          ⬇ Tasks spreadsheet (CSV)
        </a>
      </div>

      <div className="border-t border-slate-100 pt-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={s?.enabled ?? false}
              disabled={!s || toggle.isPending}
              onChange={(e) => toggle.mutate(e.target.checked)}
            />
            Weekly backup to Google Drive
          </label>
          <Button className="shrink-0 px-3 py-1.5 whitespace-nowrap" disabled={!s || backupNow.isPending} onClick={() => backupNow.mutate()}>
            {backupNow.isPending ? "Backing up…" : "Back up now"}
          </Button>
        </div>
        {s && (
          <p className="text-sm text-slate-500">
            {s.last_backup_at ? <>Last backup: {when(s.last_backup_at)}. </> : "No backups yet. "}
            Saved every Monday when something changed, in{" "}
            {s.folder_url ? (
              <a href={s.folder_url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                Learning Plan / Backups
              </a>
            ) : (
              "Learning Plan / Backups"
            )}
            ; the latest {s.keep} are kept.
          </p>
        )}
        {reauth ? (
          <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Google Drive access needs to be granted again.{" "}
            <a className="font-medium underline" href={`${loginUrl()}&consent=1`}>
              Reconnect Google Drive
            </a>
          </p>
        ) : (
          <>
            {s?.last_error && !backupNow.isSuccess && (
              <p className="mt-2 text-sm text-red-600">The last backup failed: {s.last_error}</p>
            )}
            <div className="mt-2">
              <ErrorText error={backupNow.error ?? toggle.error ?? status.error} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
