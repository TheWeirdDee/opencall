"use client";

import { use } from "react";
import { CampaignManager, OperatorShell } from "@/components/operator";

export default function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = use(params);
  return (
    <OperatorShell slug={slug}>
      <CampaignManager slug={slug} id={id} />
    </OperatorShell>
  );
}
