import { useState, type FormEvent } from "react";
import { subjectCreate, SUBJECT_COLORS } from "../../../shared/schemas";
import type { Subject } from "../../../shared/types";
import { useCreateSubject, useUpdateSubject } from "../lib/queries";
import Sheet from "./Sheet";
import { Button, ErrorText, Field, Input, Textarea } from "./ui";

/** Create (no `subject`) or edit a subject. */
export default function SubjectSheet({
  open,
  onClose,
  subject,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  subject?: Subject;
  onCreated?: (s: Subject) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={subject ? "Edit subject" : "New subject"}>
      {/* Remount the form on every open so it starts from the current values. */}
      {open && <SubjectForm subject={subject} onDone={onClose} onCreated={onCreated} />}
    </Sheet>
  );
}

function SubjectForm({
  subject,
  onDone,
  onCreated,
}: {
  subject?: Subject;
  onDone: () => void;
  onCreated?: (s: Subject) => void;
}) {
  const [name, setName] = useState(subject?.name ?? "");
  const [description, setDescription] = useState(subject?.description ?? "");
  const [color, setColor] = useState<string | undefined>(subject?.color);
  const [targetDate, setTargetDate] = useState(subject?.target_date ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useCreateSubject();
  const update = useUpdateSubject();
  const saving = create.isPending || update.isPending;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = { name, description, color, target_date: targetDate || null };
    const parsed = subjectCreate.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    if (subject) {
      await update.mutateAsync({ id: subject.id, ...input });
    } else {
      const created = await create.mutateAsync(input);
      onCreated?.(created);
    }
    onDone();
  }

  return (
    <form onSubmit={(e) => void submit(e).catch(() => undefined)} noValidate>
      <ErrorText error={create.error ?? update.error} />
      <Field label="Name" error={errors.name}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Python, Spanish, Piano" maxLength={100} autoFocus />
      </Field>
      <Field label="Description" error={errors.description}>
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="Goal, course or book you're following (optional)"
        />
      </Field>
      <Field label="Target date" error={errors.target_date} hint="When you want to finish this subject (optional).">
        <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
      </Field>
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-medium text-slate-700">Colour</legend>
        <div className="flex flex-wrap gap-2">
          {SUBJECT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Colour ${c}`}
              aria-pressed={color === c}
              className={`h-9 w-9 rounded-full ring-offset-2 transition ${color === c ? "ring-2 ring-slate-900" : ""}`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        {!subject && !color && <p className="mt-1 text-xs text-slate-500">Leave unset to pick one automatically.</p>}
      </fieldset>
      <div className="flex justify-end gap-2 pt-2">
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Saving…" : subject ? "Save" : "Create subject"}
        </Button>
      </div>
    </form>
  );
}
