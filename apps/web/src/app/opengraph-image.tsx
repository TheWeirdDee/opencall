import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "OpenCall: launch prediction markets your community asks for";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#111110", color: "#F4F0E6", padding: 72, fontFamily: "serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 34 }}>
          <div style={{ width: 52, height: 52, borderRadius: 14, background: "#D3F36C" }} />
          <span>OpenCall</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 76, lineHeight: 1.02, letterSpacing: -2 }}>
          <span>Launch prediction markets</span>
          <span>
            your community <span style={{ color: "#D3F36C", marginLeft: 18 }}>asks for.</span>
          </span>
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#B9B6A9" }}>Requests, opening liquidity and trading on Solana through PREDICT.</div>
      </div>
    ),
    size,
  );
}
