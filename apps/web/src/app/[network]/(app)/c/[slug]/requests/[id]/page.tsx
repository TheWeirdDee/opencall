import type { Metadata } from "next";
import type { Network, RequestDto } from "@opencall/shared";
import { RequestDetail } from "@/components/community";
import { serverGet } from "@/lib/api";

type Params = Promise<{ network: Network; slug: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { network, slug, id } = await params;
  const request = await serverGet<RequestDto>(network, `/requests/${id}`);
  return {
    title: request?.question ?? "Market request",
    description: request ? `A market request in this community. Status: ${request.status.replace("_", " ")}.` : undefined,
    alternates: { canonical: `/${network}/c/${slug}/requests/${id}` },
    robots: { index: false },
  };
}

export default async function RequestPage({ params }: { params: Params }) {
  const { slug, id } = await params;
  return <RequestDetail slug={slug} id={id} />;
}
