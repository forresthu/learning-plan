// Browser side of Google Drive: short-lived tokens, resumable uploads straight to Drive, and the Google Picker.
import type { DriveConfig, DriveToken } from "../../../shared/types";
import { api } from "./api";

const UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const MAX_RETRIES = 6;

let cachedToken: { token: string; expiresAt: number } | null = null;

export async function getDriveToken(force = false): Promise<string> {
  if (!force && cachedToken && cachedToken.expiresAt - Date.now() > 120_000) return cachedToken.token;
  const t = await api<DriveToken>("/api/drive/token");
  cachedToken = { token: t.access_token, expiresAt: Date.parse(t.expires_at) };
  return cachedToken.token;
}

export function getDriveFolder(subjectId: string): Promise<string> {
  return api<{ folder_id: string }>("/api/drive/folder", { method: "POST", json: { subject_id: subjectId } }).then((r) => r.folder_id);
}

export class UploadCancelled extends Error {
  constructor() {
    super("Upload cancelled");
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface XhrResult {
  status: number;
  range: string | null;
  body: string;
}

/** One PUT to the upload session. XHR (not fetch) so we get upload progress events. */
function put(url: string, headers: Record<string, string>, body: Blob | null, onProgress: (loaded: number) => void, signal?: AbortSignal) {
  return new Promise<XhrResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => resolve({ status: xhr.status, range: xhr.getResponseHeader("Range"), body: xhr.responseText });
    xhr.onerror = () => reject(new Error("network"));
    xhr.ontimeout = () => reject(new Error("network"));
    const abort = () => {
      xhr.abort();
      reject(new UploadCancelled());
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    xhr.send(body);
  });
}

/** Next byte Drive expects, from a 308 response's "Range: bytes=0-N" header. No header means nothing was stored yet. */
function nextOffset(range: string | null): number {
  const m = range?.match(/bytes=0-(\d+)/);
  return m ? Number(m[1]) + 1 : 0;
}

async function startSession(file: File, folderId: string, token: string): Promise<string> {
  const res = await fetch(`${UPLOAD_URL}?uploadType=resumable&fields=id,name,mimeType`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": file.type || "application/octet-stream",
      "x-upload-content-length": String(file.size),
    },
    body: JSON.stringify({ name: file.name, parents: [folderId] }),
  });
  const location = res.headers.get("location");
  if (!res.ok || !location) {
    if (res.status === 401) throw new Error("auth");
    throw new Error(`Couldn't start the upload (${res.status})`);
  }
  return location;
}

/**
 * Uploads a file to the given Drive folder with Drive's resumable protocol. The rest of the file goes in one request;
 * after a dropped connection we ask Drive how much arrived and carry on from there (or from the start if it can't say).
 */
export async function uploadToDrive(
  file: File,
  folderId: string,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<{ id: string; name: string; mimeType: string }> {
  let token = await getDriveToken();
  let session: string;
  try {
    session = await startSession(file, folderId, token);
  } catch (e) {
    if (!(e instanceof Error && e.message === "auth")) throw e;
    token = await getDriveToken(true);
    session = await startSession(file, folderId, token);
  }

  const total = file.size;
  const finished = (r: XhrResult) => {
    onProgress(1);
    return JSON.parse(r.body) as { id: string; name: string; mimeType: string };
  };
  let offset = 0;
  let failures = 0;
  onProgress(0);

  while (true) {
    if (signal?.aborted) throw new UploadCancelled();
    try {
      const start = offset;
      const res =
        total === 0
          ? await put(session, { "Content-Range": "bytes */0" }, null, () => {}, signal)
          : await put(
              session,
              { "Content-Range": `bytes ${start}-${total - 1}/${total}` },
              file.slice(start),
              (loaded) => onProgress((start + loaded) / total),
              signal,
            );
      if (res.status === 200 || res.status === 201) return finished(res);
      if (res.status === 404 || res.status === 410) throw new Error("The upload session expired. Please try again.");
      if (res.status !== 308 && res.status < 500 && res.status !== 429) throw new Error(`Upload failed (${res.status})`);
      throw new Error("network"); // 308 (incomplete), 5xx or 429: check status and retry
    } catch (e) {
      if (e instanceof UploadCancelled) throw e;
      if (!(e instanceof Error && e.message === "network")) throw e;
      if (++failures > MAX_RETRIES) throw new Error("Upload failed: the connection kept dropping. Please try again.");
      await sleep(Math.min(30_000, 1000 * 2 ** (failures - 1)) + Math.random() * 500);
      try {
        const status = await put(session, { "Content-Range": `bytes */${total}` }, null, () => {}, signal);
        if (status.status === 200 || status.status === 201) return finished(status);
        if (status.status === 308) offset = nextOffset(status.range);
      } catch (probeErr) {
        if (probeErr instanceof UploadCancelled) throw probeErr;
        // Still offline; the loop retries after the next back-off.
      }
    }
  }
}

// --- Google Picker -----------------------------------------------------------

declare global {
  interface Window {
    gapi?: { load: (lib: string, cb: { callback: () => void; onerror: () => void }) => void };
    google?: { picker: GooglePicker };
  }
}
// Minimal typing for the parts of the Picker API we use.
interface GooglePicker {
  PickerBuilder: new () => PickerBuilder;
  DocsView: new (viewId?: unknown) => { setIncludeFolders: (b: boolean) => unknown; setSelectFolderEnabled: (b: boolean) => unknown };
  ViewId: { DOCS: unknown };
  Feature: { MULTISELECT_ENABLED: unknown; NAV_HIDDEN: unknown };
  Action: { PICKED: string; CANCEL: string };
  Response: { ACTION: string; DOCUMENTS: string };
  Document: { ID: string };
}
interface PickerBuilder {
  addView(v: unknown): PickerBuilder;
  enableFeature(f: unknown): PickerBuilder;
  setOAuthToken(t: string): PickerBuilder;
  setDeveloperKey(k: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setOrigin(o: string): PickerBuilder;
  setCallback(cb: (data: Record<string, unknown>) => void): PickerBuilder;
  setTitle(t: string): PickerBuilder;
  build(): { setVisible(v: boolean): void };
}

let pickerLoad: Promise<void> | null = null;

function loadPicker(): Promise<void> {
  pickerLoad ??= new Promise<void>((resolve, reject) => {
    const done = () =>
      window.gapi!.load("picker", { callback: () => resolve(), onerror: () => reject(new Error("Couldn't load the Google Picker")) });
    if (window.gapi) return done();
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.async = true;
    s.onload = done;
    s.onerror = () => {
      pickerLoad = null;
      reject(new Error("Couldn't load the Google Picker"));
    };
    document.head.appendChild(s);
  });
  return pickerLoad;
}

/** Opens the Google Picker; resolves with the chosen file ids (empty if cancelled). Picked files become accessible to the app. */
export async function pickFromDrive(config: DriveConfig): Promise<string[]> {
  if (!config.picker || !config.api_key) throw new Error("Picking from Drive isn't set up");
  const [token] = await Promise.all([getDriveToken(), loadPicker()]);
  const g = window.google!.picker;
  return new Promise<string[]>((resolve) => {
    const view = new g.DocsView(g.ViewId.DOCS);
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(false);
    new g.PickerBuilder()
      .addView(view)
      .enableFeature(g.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(config.api_key!)
      .setAppId(config.app_id)
      .setOrigin(window.location.origin)
      .setTitle("Attach files from Google Drive")
      .setCallback((data) => {
        const action = data[g.Response.ACTION];
        if (action === g.Action.PICKED) {
          const docs = (data[g.Response.DOCUMENTS] as Record<string, string>[]) ?? [];
          resolve(docs.map((d) => d[g.Document.ID]).filter(Boolean));
        } else if (action === g.Action.CANCEL) {
          resolve([]);
        }
      })
      .build()
      .setVisible(true);
  });
}
