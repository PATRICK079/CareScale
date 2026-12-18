import Image from "next/image";
import Link from "next/link";
import type { ReactNode, InputHTMLAttributes } from "react";
export function Logo() {
  return (
    <Link href="/" className="cs-logo">
      <Image src="/icon.svg" alt="" width={36} height={36} />
      CareScale
    </Link>
  );
}
export function Field({
  label,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="cs-field">
      {label}
      {input.required ? " *" : ""}
      <input {...input} />
    </label>
  );
}
export function Panel({ children }: { children: ReactNode }) {
  return <div className="cs-panel">{children}</div>;
}
export function Progress({ step, total }: { step: number; total: number }) {
  return <progress aria-label="Progress" value={step} max={total} />;
}
export function Feedback({ error }: { error: string }) {
  return error ? (
    <p className="cs-error" role="alert">
      {error}
    </p>
  ) : null;
}
export function Bars({
  series,
  labels,
}: {
  series: number[][];
  labels: string[];
}) {
  const max = Math.max(1, ...series.flat());
  return (
    <div className="cs-bars">
      {labels.map((day, i) => (
        <div
          key={day}
          title={day + " · " + series.map((s) => s[i]).join(" / ")}
        >
          <div>
            {series.map((s, j) => (
              <i key={j} style={{ height: (100 * s[i]) / max + "%" }}>
                <span className="sr-only">{s[i]} </span>
              </i>
            ))}
          </div>
          {day}
        </div>
      ))}
    </div>
  );
}
export function Funnel({ values }: { values: [string, number][] }) {
  const max = Math.max(1, ...values.map((v) => v[1]));
  return (
    <div className="cs-funnel">
      {values.map(([label, value]) => (
        <div key={label}>
          {label}
          <b>{value}</b>
          <meter aria-label={label} min={0} max={max} value={value} />
        </div>
      ))}
    </div>
  );
}
