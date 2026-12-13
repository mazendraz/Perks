/**
 * A placeholder shaped like the content that is coming, instead of a lone "Loading…" line.
 * It appears only after a short delay (fast loads never flash it), pulses a few times and then
 * rests, and screen readers hear the label once.
 */
export function Skeleton({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="nq-skeleton" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="nq-skeleton-line" aria-hidden="true" />
      ))}
    </div>
  );
}
