// Types shared by the Worker API and the web client.

export interface HealthResponse {
  ok: boolean;
  app: string;
  db: "ok" | "error";
  schemaVersion: string | null;
  time: string;
}

export interface ApiError {
  error: string;
  /** Machine-readable reason, e.g. "drive_reauth". */
  code?: string;
}

export interface Subject {
  id: string;
  name: string;
  description: string | null;
  color: string;
  icon: string | null;
  target_date: string | null;
  archived: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface SubjectStats {
  total: number;
  done: number;
  skipped: number;
  overdue: number;
  /** Not done, due within the next 7 days (including today). */
  due_soon: number;
  /** Non-skipped tasks due before today: what the plan says should be finished by now. */
  planned_to_date: number;
  next_due_date: string | null;
}

export type SubjectWithStats = Subject & { stats: SubjectStats };

export interface Task {
  id: string;
  subject_id: string;
  title: string;
  notes: string | null;
  start_date: string | null;
  due_date: string | null;
  estimate_minutes: number | null;
  priority: 1 | 2 | 3;
  status: "todo" | "in_progress" | "done" | "skipped";
  completed_at: string | null;
  sort_order: number;
  original_due_date: string | null;
  reschedule_count: number;
  created_at: string;
  updated_at: string;
  /** Linked materials (present on list/get responses). */
  material_count?: number;
}

export interface ValidationError extends ApiError {
  issues?: { path: string; message: string }[];
}

export interface Me {
  id: string;
  email: string;
  name: string | null;
  picture_url: string | null;
  timezone: string;
}

export interface SignupStatus {
  /** False when the app has reached its maximum number of accounts. */
  open: boolean;
  max_users: number;
}

export type MaterialKind = "link" | "drive_file" | "note";

export interface Material {
  id: string;
  subject_id: string | null;
  kind: MaterialKind;
  title: string;
  /** Web link: the URL for links, Drive's "open" link for files. */
  url: string | null;
  drive_file_id: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  description: string | null;
  created_at: string;
  updated_at: string;
  /** How many tasks link to it. */
  task_count: number;
}

export interface DriveConfig {
  picker: boolean;
  api_key: string | null;
  app_id: string;
}

export interface DriveToken {
  access_token: string;
  expires_at: string;
}

export type SearchEntity = "subject" | "task" | "material";

/** Highlighted text uses these markers around matches (never HTML), so the client can render <mark> safely. */
export const HL_START = "\uE000";
export const HL_END = "\uE001";

export interface SearchHit {
  type: SearchEntity;
  id: string;
  /** Title with HL_START/HL_END around matched words. */
  title: string;
  /** Matching excerpt from notes/description, with markers; empty if only the title matched. */
  snippet: string;
  subject: { id: string; name: string; color: string; archived: boolean } | null;
  /** Tasks */
  status?: string;
  due_date?: string | null;
  /** Materials */
  kind?: string;
  url?: string | null;
  mime_type?: string | null;
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
  /** Matches per type, ignoring the type filter (for the tabs). */
  counts: Record<SearchEntity, number>;
}

/** A material whose Drive file contents match (from Drive's own full-text search). */
export interface DriveContentHit {
  material_id: string;
  title: string;
  url: string | null;
  mime_type: string | null;
  subject: { id: string; name: string; color: string } | null;
}

export interface BackupStatus {
  enabled: boolean;
  drive_connected: boolean;
  last_backup_at: string | null;
  last_error: string | null;
  needs_reconnect: boolean;
  folder_url: string | null;
  /** How many backups are kept in Drive. */
  keep: number;
}
