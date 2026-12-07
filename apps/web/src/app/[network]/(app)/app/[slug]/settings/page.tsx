"use client";

import { use } from "react";
import { WorkspaceSettings, OperatorShell } from "@/components/operator";

export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <OperatorShell slug={slug}>
      <WorkspaceSettings slug={slug} />
    </OperatorShell>
  );
}
