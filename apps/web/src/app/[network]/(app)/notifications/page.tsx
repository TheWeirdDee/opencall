"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COPY, type NotificationDto } from "@opencall/shared";
import { useWallet } from "@/components/providers";
import { Button, Empty, ErrorState, Loading, PageHeader, cx } from "@/components/ui";
import { get, send } from "@/lib/api";
import { local } from "@/lib/format";

export default function NotificationsPage() {
  const { network, me, setChooserOpen } = useWallet();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["private", "notifications", network, me?.wallet], queryFn: () => get<{ unread: number; items: NotificationDto[] }>(network, "/notifications"), enabled: !!me });
  const mark = useMutation({
    mutationFn: (body: { all?: boolean; ids?: string[] }) => send(network, "PATCH", "/notifications", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["private"] }),
  });
  if (!me) return <Empty title={COPY.connect} action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />;
  return (
    <div className="grid gap-8">
      <PageHeader
        title="Notifications"
        actions={
          <>
            <Link href={`/${network}/settings#notifications`} className="inline-flex min-h-11 items-center rounded-full px-4 text-sm text-muted hover:text-ink">
              Preferences
            </Link>
            <Button variant="secondary" busy={mark.isPending} disabled={!query.data?.unread} onClick={() => mark.mutate({ all: true })}>
              Mark all as read
            </Button>
          </>
        }
      />
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : !query.data?.items.length ? (
        <Empty title="You are caught up." />
      ) : (
        <ul className="grid gap-2">
          {query.data.items.map((n) => (
            <li key={n.id}>
              <Link
                href={n.href ?? "#"}
                onClick={() => !n.readAt && mark.mutate({ ids: [n.id] })}
                className={cx("flex items-start gap-3 rounded-xl border px-4 py-3 text-sm hover:border-line-strong", n.readAt ? "border-line text-muted" : "border-lime/40 text-ink")}
              >
                {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-lime" aria-label="Unread" />}
                <span className="grid gap-1">
                  <span>{n.title}</span>
                  <span className="text-xs text-faint">{local(n.createdAt)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
