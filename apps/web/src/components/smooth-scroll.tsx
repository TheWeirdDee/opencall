"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

/** Smooth wheel scrolling and anchor links. Off for reduced motion; nested scroll areas scroll natively. */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.1,
      anchors: { offset: -112 },
      allowNestedScroll: true,
      prevent: (node) => node.closest("dialog, [data-lenis-prevent]") !== null,
    });
    return () => lenis.destroy();
  }, []);
  return null;
}
