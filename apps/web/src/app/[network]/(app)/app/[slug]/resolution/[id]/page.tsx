"use client";

import { use } from "react";
import { ResolutionDesk, OperatorShell } from "@/components/operator";

export default function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = use(params);
  return (
    <OperatorShell slug={slug}>
      <ResolutionDesk slug={slug} id={id} />
    </OperatorShell>
  );
}
