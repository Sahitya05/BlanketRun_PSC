export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="card bg-cream/60 text-center">
      <p className="font-serif text-xl text-navy">{title}</p>
      <p className="mt-2 text-navy/70">{body}</p>
    </div>
  );
}

export function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="card">
      <p className="text-sm text-navy/60">{label}</p>
      <p className="mt-2 font-serif text-4xl">{value}</p>
    </div>
  );
}
