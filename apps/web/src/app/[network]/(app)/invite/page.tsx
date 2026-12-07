"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { COPY } from "@opencall/shared";
import { useWallet } from "@/components/providers";
import { Button, Notice, PageHeader, Panel } from "@/components/ui";
import { send } from "@/lib/api";

// The invitation token travels in the URL fragment, which browsers never send to servers.
export default function InvitePage() {
  const { network, ensureSession, me } = useWallet();
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    setToken(window.location.hash.slice(1) || null);
  }, []);
  const accept = useMutation({
    mutationFn: async () => {
      await ensureSession();
      return send<{ slug: string; role: string }>(network, "POST", "/invitations/accept", { token });
    },
    onSuccess: (result) => {
      history.replaceState(null, "", window.location.pathname);
      router.push(`/${network}/app/${result.slug}`);
    },
  });
  return (
    <div className="grid max-w-xl gap-6">
      <PageHeader title="Join a community as a moderator" />
      <Panel className="grid gap-4">
        {!token ? (
          <Notice tone="danger">This invitation link is incomplete. Ask the community owner for a new link.</Notice>
        ) : (
          <>
            <p className="text-sm text-muted">Accepting binds this invitation to the wallet you sign in with. Invitations work once and expire after seven days.</p>
            {accept.error && <Notice tone="danger">{(accept.error as Error).message}</Notice>}
            <Button busy={accept.isPending} onClick={() => accept.mutate()}>
              {me ? "Accept invitation" : `${COPY.connect} Then accept`}
            </Button>
          </>
        )}
      </Panel>
    </div>
  );
}
