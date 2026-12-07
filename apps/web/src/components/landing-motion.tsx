"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export function LandingMotion({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const context = gsap.context(() => {
        const sections = gsap.utils.toArray<HTMLElement>("main > section");
        const hero = sections[0];
        if (!hero) return;

        const entrance = gsap.timeline({ defaults: { ease: "power3.out", duration: 0.85 } });
        entrance
          .from("header", { y: -12, opacity: 0, duration: 0.6 })
          .from(hero.querySelectorAll("canvas"), { opacity: 0, duration: 1.6, ease: "power2.out" }, 0)
          .from(hero.querySelectorAll("[data-hero] > *"), {
            y: 28, opacity: 0, stagger: 0.12,
          }, 0.2);

        sections.slice(1).forEach((section) => {
          const content = section.lastElementChild;
          if (!content) return;
          gsap.from(content.children, {
            y: 30, opacity: 0, duration: 0.8, stagger: 0.12, ease: "power3.out",
            scrollTrigger: { trigger: section, start: "top 85%", once: true },
          });
          const cards = Array.from(section.querySelectorAll("li, dl > div")).filter((el) => !el.closest(".oc-marquee"));
          if (cards.length) {
            gsap.from(cards, {
              y: 18, opacity: 0, duration: 0.65, stagger: 0.09, ease: "power2.out",
              scrollTrigger: { trigger: cards[0], start: "top 90%", once: true },
            });
          }
        });

        gsap.from("footer > div > *", {
          y: 20, opacity: 0, duration: 0.7, stagger: 0.1, ease: "power2.out",
          scrollTrigger: { trigger: "footer", start: "top 95%", once: true },
        });
      }, root);
      return () => context.revert();
    });
    return () => media.revert();
  }, []);

  return <div ref={root} className="landing">{children}</div>;
}
