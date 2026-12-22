export default function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <section>
      <h1 className="mb-2 text-2xl font-semibold">{title}</h1>
      <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-slate-500">{note}</p>
    </section>
  );
}
