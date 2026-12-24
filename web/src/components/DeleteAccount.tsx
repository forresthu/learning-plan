import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { useUser } from "../lib/auth";
import Sheet from "./Sheet";
import { Button, ErrorText, Field, Input } from "./ui";

/** Forgets what this app saved in the browser, including data kept for offline use. */
function clearDeviceData() {
  navigator.serviceWorker?.controller?.postMessage("clear-data");
  for (const store of [localStorage, sessionStorage]) {
    for (const key of Object.keys(store)) if (key.startsWith("lp_")) store.removeItem(key);
  }
}

/** Settings → Delete account. The email must be typed, because this can't be undone. */
export default function DeleteAccount() {
  const user = useUser();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const remove = useMutation({
    mutationFn: () => api<void>("/api/me", { method: "DELETE", json: { confirm_email: typed } }),
    onSuccess: () => {
      clearDeviceData();
      // A full page load also drops everything held in memory.
      window.location.assign("/login?deleted=1");
    },
  });
  const matches = typed.trim().toLowerCase() === user.email.toLowerCase();
  const busy = remove.isPending || remove.isSuccess;

  const close = () => {
    if (busy) return;
    setOpen(false);
    setTyped("");
    remove.reset();
  };

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-1 font-medium">Delete account</h2>
      <p className="mb-3 text-sm text-slate-500">Permanently delete your account and everything in it.</p>
      <Button variant="danger" className="border border-red-200" onClick={() => setOpen(true)}>
        Delete my account…
      </Button>

      <Sheet
        open={open}
        onClose={close}
        title="Delete account?"
        footer={
          <>
            <Button className="ml-auto" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="danger"
              className="border border-red-200"
              disabled={!matches || busy}
              onClick={() => remove.mutate()}
            >
              {busy ? "Deleting…" : "Delete permanently"}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-700">
          This deletes all your subjects, tasks, notes and links, and disconnects the app from your Google account.{" "}
          <strong>It can't be undone.</strong>
        </p>
        <p className="mb-4 text-sm text-slate-700">
          Files in your Google Drive stay there, including attachments and backups. To keep a copy of your data, close this
          and use Export first.
        </p>
        <Field label={`Type ${user.email} to confirm`}>
          <Input
            type="email"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={busy}
          />
        </Field>
        <ErrorText error={remove.error} />
      </Sheet>
    </div>
  );
}
