import { DocsNav } from "@/components/docs-nav";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-14">
      <aside className="min-w-0 lg:pt-2">
        <DocsNav />
      </aside>
      <div className="min-w-0 [&_article]:lg:mx-0">{children}</div>
    </div>
  );
}
