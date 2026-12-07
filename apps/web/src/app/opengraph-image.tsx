import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "OpenCall: prediction markets your community asks for";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#111110", color: "#F4F0E6", padding: 72, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 36, fontWeight: 600 }}>
          <svg width="56" height="56" viewBox="0 0 32 32">
            <rect x="1" y="1" width="30" height="30" rx="9" fill="#D3F36C" />
            <path d="M9 11.5a4.5 4.5 0 014.5-4.5h5A4.5 4.5 0 0123 11.5v3a4.5 4.5 0 01-4.5 4.5H14l-4 3.5V18.4A4.5 4.5 0 019 14.5z" fill="#151A05" />
            <circle cx="13.5" cy="13" r="1.6" fill="#D3F36C" />
            <circle cx="18.5" cy="13" r="1.6" fill="#D3F36C" />
          </svg>
          <span>OpenCall</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 84, fontWeight: 700, lineHeight: 1, letterSpacing: -3, color: "#D3F36C" }}>
          <span>Prediction markets your</span>
          <span>community asks for.</span>
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#B9B6A9" }}>Requests, opening liquidity and trading on Solana through PREDICT.</div>
      </div>
    ),
    size,
  );
}
