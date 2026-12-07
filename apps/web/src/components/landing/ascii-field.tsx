"use client";

import { useEffect, useRef } from "react";

// Light to dense. Drawn in the mono face so every column lines up.
const RAMP = " .:-~=+*xow#M";
const LEVELS = [0, 0.1, 0.17, 0.26, 0.38, 0.55];

/** Ripple frequency and speed per variant. */
const SHAPES: Record<"hero" | "band", { freq: number; speed: number }> = {
  hero: { freq: 10, speed: 0.7 },
  band: { freq: 8, speed: 0.5 },
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (i: number, j: number) => {
  const s = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * A field of characters that ripples out from the centre, like a call going out, with a clear
 * window for the headline. Decorative: hidden from assistive technology, static for reduced motion.
 */
export function AsciiField({ variant = "hero", className = "" }: { variant?: "hero" | "band"; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const family = getComputedStyle(document.body).getPropertyValue("--font-mono").trim() || "monospace";

    let width = 0;
    let height = 0;
    let cw = 7;
    let ch = 14;
    let cols = 0;
    let rows = 0;
    const shape = SHAPES[variant];
    // The clear window wraps the element marked data-ascii-window, so text never sits on glyphs.
    const window_ = { cx: 0, cy: 0, rx: 1, ry: 1 };
    const pointer = { x: -9999, y: -9999, strength: 0 };

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const size = width < 640 ? 10 : 12;
      ctx.font = `500 ${size}px ${family}`;
      ctx.textBaseline = "top";
      cw = ctx.measureText("M").width;
      ch = Math.round(size * 1.3);
      cols = Math.ceil(width / cw) + 1;
      rows = Math.ceil(height / ch) + 1;
      const target = host.querySelector<HTMLElement>("[data-ascii-window]");
      const box = target?.getBoundingClientRect();
      if (box && box.width > 0) {
        window_.cx = box.left - rect.left + box.width / 2;
        window_.cy = box.top - rect.top + box.height / 2;
        // A squircle (power 4) through the box corners is ~1.19x each half-size; pad beyond that.
        // Centred text rarely reaches the box corners, so the window can sit close to the box.
        window_.rx = Math.min(width * 0.62, (box.width / 2) * 1.04 + 12);
        window_.ry = (box.height / 2) * 1.06 + 12;
      } else {
        Object.assign(window_, { cx: width / 2, cy: height / 2, rx: width * 0.34, ry: height * 0.34 });
      }
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, width, height);
      const lines: string[][] = LEVELS.map(() => []);
      const { cx, cy } = window_;
      const scale = Math.min(width, height) / 2;
      for (let j = 0; j < rows; j++) {
        const rowChars: string[][] = LEVELS.map(() => new Array<string>(cols).fill(" "));
        const used = new Array<boolean>(LEVELS.length).fill(false);
        const y = j * ch + ch / 2;
        for (let i = 0; i < cols; i++) {
          const x = i * cw + cw / 2;
          const e = Math.pow(((x - cx) / window_.rx) ** 4 + ((y - cy) / window_.ry) ** 4, 0.25);
          const outside = smooth(1, 1.14, e);
          if (outside <= 0.01) continue;
          const d = Math.hypot(x - cx, (y - cy) * 1.25) / scale;
          const ring = 0.5 + 0.5 * Math.sin(d * shape.freq - t * shape.speed);
          const edge = smooth(1.05, 1.9, e);
          const grain = hash(i, j);
          let v = outside * (0.2 + 0.42 * ring * ring + 0.45 * edge) + (grain - 0.5) * 0.2;
          if (pointer.strength > 0) {
            const p = Math.hypot(x - pointer.x, y - pointer.y) / 140;
            v += pointer.strength * 0.55 * Math.exp(-p * p) * outside;
          }
          v = Math.min(1, Math.max(0, v));
          if (v < 0.08) continue;
          const glyph = RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))];
          const level = Math.min(LEVELS.length - 1, Math.max(1, Math.floor(v * LEVELS.length)));
          rowChars[level][i] = glyph;
          used[level] = true;
        }
        for (let l = 1; l < LEVELS.length; l++) lines[l][j] = used[l] ? rowChars[l].join("") : "";
      }
      for (let l = 1; l < LEVELS.length; l++) {
        ctx.fillStyle = `rgba(211, 243, 108, ${LEVELS[l]})`;
        for (let j = 0; j < rows; j++) {
          const text = lines[l][j];
          if (text) ctx.fillText(text, 0, j * ch);
        }
      }
    };

    resize();
    // Measure again once the mono face has loaded, so the columns use its real advance.
    void document.fonts?.ready.then(() => {
      resize();
      if (reduce) draw(0);
    });
    let frame = 0;
    let last = 0;
    let visible = true;
    const start = performance.now();
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (!visible || now - last < 33) return;
      last = now;
      pointer.strength *= 0.94;
      draw((now - start) / 1000);
    };
    if (reduce) draw(0);
    else frame = requestAnimationFrame(loop);

    const onResize = () => {
      resize();
      if (reduce) draw(0);
    };
    const onMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.strength = 1;
    };
    const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    observer.observe(canvas);
    const sizeObserver = new ResizeObserver(onResize);
    sizeObserver.observe(host);
    if (!reduce) host.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      sizeObserver.disconnect();
      host.removeEventListener("pointermove", onMove);
    };
  }, [variant]);

  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none absolute inset-0 ${className}`} />;
}
