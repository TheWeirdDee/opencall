import type { ReactNode } from "react";

/** Long-form page body with consistent heading and paragraph rhythm. */
export function Prose({ title, lead, updated, children }: { title: string; lead?: ReactNode; updated?: string; children: ReactNode }) {
  return (
    <article className="mx-auto grid w-full max-w-3xl gap-8">
      <header className="grid gap-4 border-b border-line pb-8">
        <h1 className="font-display text-5xl leading-tight tracking-tight">{title}</h1>
        {lead && <p className="text-lg text-muted">{lead}</p>}
        {updated && <p className="text-xs text-faint">Last updated {updated}</p>}
      </header>
      <div className="grid gap-6 text-[15px] leading-7 text-muted [&_a]:text-ink [&_a]:underline [&_a]:decoration-line-strong [&_a:hover]:decoration-lime [&_h2]:mt-4 [&_h2]:text-2xl [&_h2]:font-medium [&_h2]:text-ink [&_h3]:font-medium [&_h3]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-ink [&_ul]:grid [&_ul]:gap-2">
        {children}
      </div>
    </article>
  );
}
