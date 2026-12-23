// TanStack Query hooks for subjects and tasks.
import { keepPreviousData, type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MaterialCreate, MaterialUpdate, SubjectCreate, SubjectUpdate, TaskBulk, TaskCreate, TaskUpdate } from "../../../shared/schemas";
import type { DriveConfig, DriveContentHit, Material, SearchEntity, SearchResponse, Subject, SubjectWithStats, Task } from "../../../shared/types";
import type { AiStatus, PlanDraft, PlanRequest, PlanSave, PlanSaveResult } from "../../../shared/planner";
import { api } from "./api";

export interface TaskFilter {
  subject?: string;
  status?: Task["status"];
  open?: "1";
  from?: string;
  to?: string;
}

export const keys = {
  subjects: (archived: boolean) => ["subjects", { archived }] as const,
  subject: (id: string) => ["subject", id] as const,
  tasks: (f: TaskFilter) => ["tasks", f] as const,
};

function qs(f: TaskFilter) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Subject stats depend on tasks, so any change refreshes both. */
function invalidateAll(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["subjects"] }),
    qc.invalidateQueries({ queryKey: ["subject"] }),
    qc.invalidateQueries({ queryKey: ["tasks"] }),
  ]);
}

// --- Subjects --------------------------------------------------------------

export function useSubjects(archived = false) {
  return useQuery({
    queryKey: keys.subjects(archived),
    queryFn: () => api<SubjectWithStats[]>(`/api/subjects${archived ? "?archived=1" : ""}`),
  });
}

export function useSubject(id: string) {
  return useQuery({ queryKey: keys.subject(id), queryFn: () => api<SubjectWithStats>(`/api/subjects/${id}`) });
}

export function useCreateSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SubjectCreate) => api<Subject>("/api/subjects", { method: "POST", json: input }),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useUpdateSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: SubjectUpdate & { id: string }) =>
      api<Subject>(`/api/subjects/${id}`, { method: "PATCH", json: patch }),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useDeleteSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/subjects/${id}`, { method: "DELETE" }),
    onSuccess: async (_d, id) => {
      // Cancel and drop the deleted subject's query first so the still-mounted page doesn't refetch it (404).
      await qc.cancelQueries({ queryKey: keys.subject(id) });
      qc.removeQueries({ queryKey: keys.subject(id) });
      qc.removeQueries({ queryKey: keys.tasks({ subject: id }) });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["subjects"] }),
        qc.invalidateQueries({ queryKey: ["tasks"] }),
      ]);
    },
  });
}

// --- Tasks -----------------------------------------------------------------

export function useTasks(filter: TaskFilter, enabled = true) {
  return useQuery({ queryKey: keys.tasks(filter), queryFn: () => api<Task[]>(`/api/tasks${qs(filter)}`), enabled });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskCreate) => api<Task>("/api/tasks", { method: "POST", json: input }),
    onSuccess: () => invalidateAll(qc),
  });
}

/** Optimistic: the change shows at once in every cached task list, and rolls back on error. */
export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: TaskUpdate & { id: string }) =>
      api<Task>(`/api/tasks/${id}`, { method: "PATCH", json: patch }),
    onMutate: async ({ id, ...patch }) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      const snapshots = qc.getQueriesData<Task[]>({ queryKey: ["tasks"] });
      qc.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (list) =>
        list?.map((t) =>
          t.id === id
            ? ({
                ...t,
                ...patch,
                completed_at:
                  patch.status === undefined
                    ? t.completed_at
                    : patch.status === "done"
                      ? new Date().toISOString()
                      : null,
              } as Task)
            : t,
        ),
      );
      return { snapshots };
    },
    onError: (_e, _v, ctx) => ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSettled: () => invalidateAll(qc),
  });
}

export function useBulkTasks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskBulk) => api<Task[]>("/api/tasks/bulk", { method: "POST", json: input }),
    onSettled: () => invalidateAll(qc),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/tasks/${id}`, { method: "DELETE" }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      const snapshots = qc.getQueriesData<Task[]>({ queryKey: ["tasks"] });
      qc.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (list) => list?.filter((t) => t.id !== id));
      return { snapshots };
    },
    onError: (_e, _v, ctx) => ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSettled: () => invalidateAll(qc),
  });
}

// --- Materials ---------------------------------------------------------------

export interface MaterialFilter {
  subject?: string;
  task?: string;
}

function invalidateMaterials(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["materials"] }),
    // Task rows show a material count.
    qc.invalidateQueries({ queryKey: ["tasks"] }),
  ]);
}

export function useMaterials(filter: MaterialFilter, enabled = true) {
  const p = new URLSearchParams();
  if (filter.subject) p.set("subject", filter.subject);
  if (filter.task) p.set("task", filter.task);
  return useQuery({
    queryKey: ["materials", filter] as const,
    queryFn: () => api<Material[]>(`/api/materials?${p}`),
    enabled,
  });
}

export function useCreateMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MaterialCreate) => api<Material>("/api/materials", { method: "POST", json: input }),
    onSuccess: () => invalidateMaterials(qc),
  });
}

export function useUpdateMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: MaterialUpdate & { id: string }) =>
      api<Material>(`/api/materials/${id}`, { method: "PATCH", json: patch }),
    onSuccess: () => invalidateMaterials(qc),
  });
}

export function useDeleteMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, trashFile }: { id: string; trashFile?: boolean }) =>
      api<void>(`/api/materials/${id}${trashFile ? "?trash=1" : ""}`, { method: "DELETE" }),
    onSuccess: () => invalidateMaterials(qc),
  });
}

export function useLinkMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, materialId, link }: { taskId: string; materialId: string; link: boolean }) =>
      api<void>(`/api/tasks/${taskId}/materials/${materialId}`, { method: link ? "POST" : "DELETE" }),
    onSuccess: () => invalidateMaterials(qc),
  });
}

export function useDriveConfig() {
  return useQuery({ queryKey: ["drive-config"], queryFn: () => api<DriveConfig>("/api/drive/config"), staleTime: Infinity });
}

export function useTask(id: string | null) {
  return useQuery({
    queryKey: ["task", id] as const,
    queryFn: () => api<Task>(`/api/tasks/${id}`),
    enabled: id !== null,
    staleTime: 0,
  });
}

// --- Search ------------------------------------------------------------------

export interface SearchParams {
  q: string;
  type?: SearchEntity;
  subject?: string;
  archived?: boolean;
}

export function useSearch(p: SearchParams) {
  const qs = new URLSearchParams({ q: p.q });
  if (p.type) qs.set("type", p.type);
  if (p.subject) qs.set("subject", p.subject);
  if (p.archived) qs.set("archived", "1");
  return useQuery({
    queryKey: ["search", p] as const,
    queryFn: ({ signal }) => api<SearchResponse>(`/api/search?${qs}`, { signal }),
    enabled: p.q.trim().length > 0,
    placeholderData: keepPreviousData, // keep showing old results while the next ones load
    staleTime: 10_000,
  });
}

export function useDriveContentSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ["search-drive", q] as const,
    queryFn: ({ signal }) => api<DriveContentHit[]>(`/api/search/drive?${new URLSearchParams({ q })}`, { signal }),
    enabled: enabled && q.trim().length >= 3,
    staleTime: 60_000,
    retry: false,
  });
}

// --- AI plan builder ---------------------------------------------------------

export function useAiStatus() {
  return useQuery({ queryKey: ["ai-status"], queryFn: () => api<AiStatus>("/api/ai/status"), staleTime: 60_000 });
}

export function useGeneratePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlanRequest) => api<PlanDraft>("/api/ai/plan", { method: "POST", json: input }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["ai-status"] }),
  });
}

export function useSavePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlanSave) => api<PlanSaveResult>("/api/ai/plan/save", { method: "POST", json: input }),
    onSuccess: () => Promise.all([invalidateAll(qc), qc.invalidateQueries({ queryKey: ["materials"] })]),
  });
}
