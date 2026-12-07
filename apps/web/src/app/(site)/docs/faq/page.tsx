import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import { Prose } from "@/components/prose";
import { FAQ } from "@/lib/faq";

export const metadata: Metadata = pageMeta("FAQ", "Short answers about OpenCall commitments, refunds, resolution, fees and devnet.", "/docs/faq");

export default function FaqPage() {
  return (
    <Prose title="Frequently asked questions">
      {FAQ.map((item) => (
        <section key={item.q} className="grid gap-2">
          <h2>{item.q}</h2>
          <p>{item.a}</p>
        </section>
      ))}
    </Prose>
  );
}
