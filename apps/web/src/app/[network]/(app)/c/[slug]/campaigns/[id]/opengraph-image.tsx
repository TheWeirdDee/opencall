import { ImageResponse } from "next/og";
import type { CampaignDto, Network } from "@opencall/shared";
import { serverGet } from "@/lib/api";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "OpenCall campaign";

export default async function Image({ params }: { params: Promise<{ network: Network; id: string }> }) {
  const { network, id } = await params;
  const campaign = await serverGet<CampaignDto>(network, `/campaigns/${id}`, 60);
  const question = campaign?.question ?? "Community prediction market";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#111110", color: "#F4F0E6", padding: 64, fontFamily: "serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 30 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: "#D3F36C" }} />
          <span>OpenCall</span>
          <span style={{ marginLeft: "auto", fontSize: 24, color: network === "devnet" ? "#F2B84B" : "#B9B6A9", border: "2px solid", borderRadius: 999, padding: "6px 18px" }}>
            {network === "devnet" ? "Devnet test market" : "Mainnet"}
          </span>
        </div>
        <div style={{ display: "flex", fontSize: question.length > 90 ? 52 : 66, lineHeight: 1.08, letterSpacing: -1 }}>{question}</div>
        <div style={{ display: "flex", gap: 24, fontSize: 28, color: "#B9B6A9" }}>
          <span style={{ color: "#D3F36C" }}>{campaign?.stateLabel ?? "Campaign"}</span>
          <span>{campaign?.workspaceName ?? ""}</span>
        </div>
      </div>
    ),
    size,
  );
}
