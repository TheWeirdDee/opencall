import type { Metadata } from "next";
import { Prose } from "@/components/prose";
import { FAQ } from "@/lib/faq";

export const metadata: Metadata = { title: "FAQ" };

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
