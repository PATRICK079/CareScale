import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export function Switcher({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: string[];
  value: string;
  change: (name: string) => void;
}) {
  return (
    <div className="view-switch" role="group" aria-label={label}>
      {options.map((name) => (
        <button
          type="button"
          className="light"
          key={name}
          aria-pressed={value === name}
          onClick={() => change(name)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
export function Numbers({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="v3-stats">
      {items.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Sheet({
  id,
  title,
  summary,
  children,
  error,
}: {
  id: string;
  title: string;
  summary: ReactNode;
  children: ReactNode;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <details
      className="sheet"
      id={id}
      onToggle={(e) => {
        const dialog = ref.current;
        if (!dialog) return;
        if (e.currentTarget.open && !dialog.open) dialog.showModal();
        else if (!e.currentTarget.open) dialog.close();
      }}
    >
      <summary aria-haspopup="dialog">{summary}</summary>
      <dialog
        className="v3-side"
        ref={ref}
        aria-label={title}
        onClose={(e) => {
          (e.currentTarget.parentElement as HTMLDetailsElement).open = false;
        }}
      >
        <header>
          <h2>{title}</h2>
          <button
            className="light"
            aria-label="Close details"
            onClick={() => ref.current?.close()}
          >
            <X />
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        {children}
      </dialog>
    </details>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className={
        "overlay v3-modal" + (title === "Invite" ? " invite-sheet" : "")
      }
      ref={ref}
      aria-label={title}
      onCancel={close}
    >
      <section>{children}</section>
    </dialog>
  );
}
