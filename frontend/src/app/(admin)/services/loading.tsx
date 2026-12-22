export default function ServicesLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading services"
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-2">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-muted" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-muted" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="h-28 animate-pulse rounded-2xl border border-border/70 bg-card"
          />
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-2xl border border-border/70 bg-card" />
    </div>
  );
}
