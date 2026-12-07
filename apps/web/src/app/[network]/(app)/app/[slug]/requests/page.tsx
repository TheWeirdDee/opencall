"use client";

import { use } from "react";
import { RequestQueue, OperatorShell } from "@/components/operator";

export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <OperatorShell slug={slug}>
      <RequestQueue slug={slug} />
    </OperatorShell>
  );
}
