import { RequestForm } from "@/components/community";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Request a market", robots: { index: false } };

export default async function NewRequestPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <div className="grid gap-8">
      <PageHeader title="Request a market">Ask a sourced YES or NO question. Moderators review it before any market brief is drafted.</PageHeader>
      <RequestForm slug={slug} />
    </div>
  );
}
