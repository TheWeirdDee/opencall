"use client";

import Link from "next/link";
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { explorerAddressUrl, explorerTxUrl, type CampaignState, type Network } from "@opencall/shared";
import { short } from "@/lib/format";
import { Alert, Check, Clock, Copy as CopyIcon, Dot, External, Lock } from "./icons";

export const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-lime text-lime-ink hover:bg-[#e2ff86] disabled:bg-line disabled:text-faint",
  secondary: "border border-line-strong text-ink hover:border-ink/60 hover:bg-raised disabled:text-faint disabled:border-line",
  ghost: "text-muted hover:text-ink hover:bg-raised disabled:text-faint",
  danger: "border border-danger/60 text-danger hover:bg-danger/10 disabled:opacity-50",
};
const buttonBase =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed";

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }>(
  function Button({ variant = "primary", busy, className, children, disabled, ...props }, ref) {
    return (
      <button ref={ref} className={cx(buttonBase, variants[variant], className)} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
        {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
        {children}
      </button>
    );
  },
);

export function LinkButton({ href, variant = "primary", className, children, external }: { href: string; variant?: Variant; className?: string; children: ReactNode; external?: boolean }) {
  const classes = cx(buttonBase, variants[variant], className);
  if (external) {
    return (
      <a href={href} className={classes} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}

export function Panel({ children, className, as: Tag = "section", ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" | "aside"; "aria-labelledby"?: string }) {
  return (
    <Tag className={cx("rounded-card border border-line bg-panel p-5 sm:p-6", className)} {...rest}>
      {children}
    </Tag>
  );
}

export function Badge({ children, tone = "neutral", icon }: { children: ReactNode; tone?: "neutral" | "lime" | "amber" | "danger" | "yes" | "no"; icon?: ReactNode }) {
  const tones = {
    neutral: "border-line-strong text-muted",
    lime: "border-lime/50 text-lime",
    amber: "border-amber/50 text-amber",
    danger: "border-danger/50 text-danger",
    yes: "border-yes/50 text-yes",
    no: "border-no/50 text-no",
  };
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium", tones[tone])}>
      {icon}
      {children}
    </span>
  );
}

const STATE_TONE: Partial<Record<CampaignState, "lime" | "amber" | "danger" | "neutral">> = {
  funding: "lime",
  target_met: "lime",
  eligible: "lime",
  live: "lime",
  launch_pending: "amber",
  creation_pending: "amber",
  resolution_pending: "amber",
  trading_ended: "amber",
  launch_blocked: "danger",
  quarantined: "danger",
  refund_available: "amber",
};

export function StateBadge({ state, label }: { state: CampaignState; label: string }) {
  const tone = STATE_TONE[state] ?? "neutral";
  const icon =
    tone === "lime" ? <Dot width={10} height={10} /> : tone === "danger" ? <Alert width={12} height={12} /> : tone === "amber" ? <Clock width={12} height={12} /> : <Check width={12} height={12} />;
  return (
    <Badge tone={tone} icon={icon}>
      {label}
    </Badge>
  );
}

export function Outcome({ side }: { side: "yes" | "no" }) {
  return (
    <Badge tone={side} icon={side === "yes" ? <Check width={12} height={12} /> : <span aria-hidden>×</span>}>
      {side.toUpperCase()}
    </Badge>
  );
}

export function Field({ label, hint, error, children, id }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string, describedBy?: string) => ReactNode; id?: string }) {
  const auto = useId();
  const fieldId = id ?? auto;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={fieldId} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children(fieldId, [hintId, errorId].filter(Boolean).join(" ") || undefined)}
      {hint && (
        <p id={hintId} className="text-xs text-faint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const control =
  "w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-faint focus:border-lime/70 focus:outline-none aria-[invalid=true]:border-danger/70";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cx(control, "min-h-11", className)} {...props} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cx(control, "min-h-24", className)} {...props} />;
});
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(control, "min-h-11", className)} {...props} />;
}

export function Notice({ tone = "neutral", children, title }: { tone?: "neutral" | "amber" | "danger" | "lime"; children: ReactNode; title?: string }) {
  const tones = {
    neutral: "border-line bg-raised text-muted",
    amber: "border-amber/40 bg-amber/5 text-ink",
    danger: "border-danger/40 bg-danger/5 text-ink",
    lime: "border-lime/40 bg-lime/5 text-ink",
  };
  const icon = tone === "amber" || tone === "danger" ? <Alert className={tone === "amber" ? "text-amber" : "text-danger"} /> : tone === "lime" ? <Check className="text-lime" /> : null;
  return (
    <div className={cx("flex gap-3 rounded-xl border px-4 py-3 text-sm", tones[tone])} role={tone === "danger" ? "alert" : undefined}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">
        {title && <p className="font-medium text-ink">{title}</p>}
        <div className={title ? "mt-0.5" : undefined}>{children}</div>
      </div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-3 rounded-card border border-dashed border-line px-6 py-12 text-center">
      <p className="font-medium text-ink">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = (error as Error)?.message ?? "We could not load this page.";
  const requestId = (error as { requestId?: string })?.requestId;
  return (
    <div className="grid place-items-center gap-3 rounded-card border border-danger/30 px-6 py-10 text-center" role="alert">
      <p className="font-medium text-ink">We could not load this page.</p>
      <p className="max-w-md text-sm text-muted">{message}</p>
      {requestId && <p className="font-mono text-xs text-faint">Reference {requestId}</p>}
      {retry && (
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-lg bg-raised", className)} aria-hidden />;
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="grid gap-3" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-faint">{label}</dt>
      <dd className="num mt-1 truncate text-lg text-ink">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-faint">{hint}</dd>}
    </div>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs text-muted hover:bg-raised hover:text-ink"
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => {});
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      aria-label={`${label}: ${value}`}
    >
      {done ? <Check width={14} height={14} /> : <CopyIcon width={14} height={14} />}
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </button>
  );
}

export function Address({ network, address, tx, label }: { network: Network; address: string | null | undefined; tx?: boolean; label?: string }) {
  if (!address) return <span className="text-faint">Unavailable</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <a
        href={tx ? explorerTxUrl(network, address) : explorerAddressUrl(network, address)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-mono text-sm text-ink underline decoration-line-strong hover:decoration-lime"
        title={address}
      >
        {label ?? short(address, tx ? 6 : 4)}
        <External width={12} height={12} />
        <span className="sr-only">(opens Solana Explorer)</span>
      </a>
      <CopyButton value={address} label="Copy" />
    </span>
  );
}

export function Progress({ value, max, label }: { value: bigint; max: bigint; label: string }) {
  const ratio = max > 0n ? Number((value * 10_000n) / max) / 10_000 : 0;
  return (
    <div>
      <div className="h-2 overflow-hidden rounded-full bg-raised" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(ratio, 1) * 100)}>
        <div className="h-full rounded-full bg-lime transition-[width]" style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto rounded-full border border-line p-1">
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="tab"
          type="button"
          aria-selected={value === tab.id}
          tabIndex={value === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            const next = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
            onChange(tabs[next].id);
            refs.current[next]?.focus();
          }}
          className={cx(
            "min-h-9 shrink-0 rounded-full px-4 text-sm transition-colors",
            value === tab.id ? "bg-ink text-canvas" : "text-muted hover:text-ink",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Native dialog: focus is trapped and Escape closes it. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-card border border-line bg-panel p-0 text-ink"
    >
      <div className="grid gap-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-lg font-medium">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="rounded-full px-2 text-muted hover:text-ink" aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <Lock /> {children}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-sm text-muted">{eyebrow}</div>}
        <h1 className="text-2xl font-medium tracking-tight text-ink sm:text-3xl">{title}</h1>
        {children && <div className="mt-2 max-w-2xl text-muted">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
