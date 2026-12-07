"use client";

import Link from "next/link";
import { useWallet } from "@/components/providers";
import { Badge, Button, Empty, LinkButton, Loading, PageHeader } from "@/components/ui";

export default function OperatorHome() {
  const { network, me, meLoading, setChooserOpen } = useWallet();
  if (meLoading) return <Loading />;
  if (!me) return <Empty title="Connect a wallet to manage communities." action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />;
  return (
    <div className="grid gap-6">
      <PageHeader title="Your communities" actions={<LinkButton href={`/${network}/app/new`}>Create a community</LinkButton>} />
      {me.memberships.length ? (
        <ul className="grid gap-2">
          {me.memberships.map((m) => (
            <li key={m.workspaceId}>
              <Link href={`/${network}/app/${m.slug}`} className="flex items-center justify-between rounded-xl border border-line px-4 py-3 hover:border-line-strong">
                {m.name}
                <Badge>{m.role}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="This wallet does not operate a community yet." action={<LinkButton href={`/${network}/app/new`}>Create a community</LinkButton>} />
      )}
    </div>
  );
}
