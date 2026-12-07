// Decorative SVG illustrations for the landing page. Schematic only: no balances, prices or counts.
import type { CSSProperties } from "react";

const C = {
  lime: "#D3F36C",
  limeInk: "#151A05",
  yes: "#7FD8C4",
  no: "#C4B2FF",
  ink: "#F4F0E6",
  muted: "#B9B6A9",
  line: "#33332D",
  lineStrong: "#4A4A42",
  panel: "#1A1A18",
  raised: "#22221F",
  amber: "#F2B84B",
};

const delay = (s: number): CSSProperties => ({ animationDelay: `${s}s` });

function Frame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <svg viewBox="0 0 220 200" className="h-auto w-full" role="img" aria-label={label}>
      {children}
    </svg>
  );
}

export function RequestsArt() {
  const bubble = (x: number, y: number, w: number, d: number, tone: string, mark: string) => (
    <g className="oc-float" style={delay(d)}>
      <rect x={x} y={y} width={w} height={42} rx={14} fill={C.raised} stroke={tone} strokeWidth={1.5} />
      <path d={`M${x + 18} ${y + 42} l-6 12 l16 -12z`} fill={C.raised} stroke={tone} strokeWidth={1.5} strokeLinejoin="round" />
      <rect x={x + 16} y={y + 14} width={w - 60} height={5} rx={2.5} fill={C.lineStrong} />
      <rect x={x + 16} y={y + 24} width={w - 80} height={5} rx={2.5} fill={C.line} />
      <text x={x + w - 26} y={y + 30} fontSize={22} fontFamily="Georgia, serif" fill={tone} textAnchor="middle">
        {mark}
      </text>
    </g>
  );
  return (
    <Frame label="Members posting market questions">
      {bubble(22, 26, 150, 0, C.lime, "?")}
      {bubble(54, 84, 140, 1.2, C.yes, "?")}
      {bubble(16, 140, 126, 2.1, C.no, "?")}
    </Frame>
  );
}

export function BriefArt() {
  return (
    <Frame label="A signed market brief">
      <g className="oc-float" style={delay(0.6)}>
        <rect x={52} y={18} width={116} height={156} rx={12} fill={C.raised} stroke={C.lineStrong} strokeWidth={1.5} />
        <rect x={68} y={38} width={64} height={7} rx={3.5} fill={C.ink} opacity={0.85} />
        {[58, 70, 82, 94, 106, 118].map((y, i) => (
          <rect key={y} x={68} y={y} width={i % 3 === 2 ? 52 : 84} height={4} rx={2} fill={C.line} />
        ))}
        <path d="M68 146 c10 -10 18 8 28 -2 s16 -8 22 2" fill="none" stroke={C.muted} strokeWidth={1.5} strokeLinecap="round" />
      </g>
      <g className="oc-pulse">
        <circle cx={160} cy={150} r={24} fill={C.lime} />
        <path d="M149 150 l7 7 l14 -15" fill="none" stroke={C.limeInk} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </Frame>
  );
}

export function VaultArt() {
  return (
    <Frame label="Commitments filling a vault">
      <defs>
        <clipPath id="oc-jar">
          <path d="M66 62 h88 v96 a18 18 0 0 1 -18 18 h-52 a18 18 0 0 1 -18 -18z" />
        </clipPath>
      </defs>
      {[0, 0.8, 1.6].map((d, i) => (
        <circle key={d} className="oc-drop" style={delay(d)} cx={92 + i * 18} cy={22} r={5} fill={i === 1 ? C.no : C.yes} />
      ))}
      <g clipPath="url(#oc-jar)">
        <rect x={66} y={62} width={88} height={114} fill={C.panel} />
        <rect className="oc-fill" x={66} y={92} width={88} height={84} fill={C.yes} opacity={0.85} />
        <rect className="oc-fill" style={delay(0.4)} x={66} y={132} width={88} height={44} fill={C.no} opacity={0.9} />
      </g>
      <path d="M66 62 h88 v96 a18 18 0 0 1 -18 18 h-52 a18 18 0 0 1 -18 -18z" fill="none" stroke={C.ink} strokeWidth={2} />
      <rect x={58} y={50} width={104} height={14} rx={5} fill={C.raised} stroke={C.ink} strokeWidth={2} />
      <path d="M40 120 h14 M166 120 h14" stroke={C.lineStrong} strokeWidth={2} strokeLinecap="round" className="oc-dash" />
    </Frame>
  );
}

export function MarketArt() {
  return (
    <Frame label="A market with YES and NO prices moving">
      <rect x={24} y={30} width={172} height={136} rx={12} fill={C.raised} stroke={C.lineStrong} strokeWidth={1.5} />
      {[64, 98, 132].map((y) => (
        <line key={y} x1={36} x2={184} y1={y} y2={y} stroke={C.line} strokeWidth={1} />
      ))}
      <path
        className="oc-draw"
        style={{ ["--len" as string]: 260 } as CSSProperties}
        d="M36 118 C60 112 70 96 92 100 S126 74 146 78 S172 56 184 52"
        fill="none"
        stroke={C.yes}
        strokeWidth={3}
        strokeLinecap="round"
      />
      <path
        className="oc-draw"
        style={{ ["--len" as string]: 260, animationDelay: "0.3s" } as CSSProperties}
        d="M36 80 C60 86 70 102 92 98 S126 124 146 120 S172 142 184 146"
        fill="none"
        stroke={C.no}
        strokeWidth={3}
        strokeLinecap="round"
      />
      <g fontFamily="ui-sans-serif, system-ui" fontSize={11} fontWeight={600}>
        <rect x={142} y={36} width={40} height={18} rx={5} fill={C.yes} />
        <text x={162} y={49} textAnchor="middle" fill={C.limeInk}>
          YES
        </text>
        <rect x={142} y={142} width={40} height={18} rx={5} fill={C.no} />
        <text x={162} y={155} textAnchor="middle" fill={C.limeInk}>
          NO
        </text>
      </g>
    </Frame>
  );
}

export function ResolveArt() {
  return (
    <Frame label="An authority resolving the market">
      <circle cx={110} cy={100} r={64} fill="none" stroke={C.line} strokeWidth={1.5} />
      <circle cx={110} cy={100} r={64} fill="none" stroke={C.lime} strokeWidth={2} strokeDasharray="6 10" className="oc-orbit" />
      <g className="oc-pulse">
        <circle cx={110} cy={100} r={34} fill={C.lime} />
        <path d="M96 100 l10 10 l18 -20" fill="none" stroke={C.limeInk} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </Frame>
  );
}

/** Problem section: questions scattered across chats versus one public page. */
export function ProblemArt() {
  const scattered = [
    [20, 40, C.yes, 0],
    [120, 18, C.no, 0.7],
    [60, 112, C.lime, 1.4],
    [150, 96, C.amber, 2],
    [26, 186, C.no, 2.6],
    [132, 176, C.yes, 3.1],
  ] as const;
  return (
    <svg viewBox="0 0 560 280" className="h-auto w-full" role="img" aria-label="Questions scattered across chats, then gathered on one page">
      {scattered.map(([x, y, tone, d]) => (
        <g key={`${x}-${y}`} className="oc-float" style={delay(d)}>
          <rect x={x} y={y} width={92} height={34} rx={11} fill={C.raised} stroke={tone} strokeWidth={1.25} opacity={0.9} />
          <rect x={x + 12} y={y + 11} width={48} height={4} rx={2} fill={C.lineStrong} />
          <rect x={x + 12} y={y + 20} width={34} height={4} rx={2} fill={C.line} />
          <text x={x + 76} y={y + 24} fontSize={16} fontFamily="Georgia, serif" fill={tone} textAnchor="middle">
            ?
          </text>
        </g>
      ))}
      <path d="M262 140 h52" stroke={C.lime} strokeWidth={2} strokeLinecap="round" className="oc-dash" />
      <path d="M306 132 l10 8 l-10 8" fill="none" stroke={C.lime} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <g>
        <rect x={334} y={30} width={204} height={220} rx={16} fill={C.raised} stroke={C.lineStrong} strokeWidth={1.5} />
        <rect x={352} y={52} width={120} height={9} rx={4.5} fill={C.ink} opacity={0.9} />
        <rect x={352} y={70} width={150} height={5} rx={2.5} fill={C.line} />
        <rect x={352} y={82} width={130} height={5} rx={2.5} fill={C.line} />
        <rect x={352} y={108} width={168} height={8} rx={4} fill={C.panel} stroke={C.line} />
        <rect x={352} y={108} width={110} height={8} rx={4} fill={C.lime} />
        <g fontFamily="ui-sans-serif, system-ui" fontSize={10} fill={C.muted}>
          <text x={352} y={140}>
            Rules
          </text>
          <text x={352} y={168}>
            Funding
          </text>
          <text x={352} y={196}>
            Trading
          </text>
          <text x={352} y={224}>
            Settlement
          </text>
        </g>
        {[136, 164, 192, 220].map((y, i) => (
          <circle key={y} className="oc-pulse" style={delay(i * 0.5)} cx={514} cy={y - 4} r={5} fill={i < 2 ? C.lime : C.lineStrong} />
        ))}
      </g>
    </svg>
  );
}

export function PersonaArt({ kind }: { kind: "operator" | "member" | "builder" }) {
  return (
    <svg viewBox="0 0 120 96" className="h-24 w-auto" aria-hidden>
      {kind === "operator" && (
        <>
          <rect x={16} y={20} width={68} height={52} rx={10} fill={C.raised} stroke={C.lineStrong} />
          <rect x={28} y={12} width={68} height={52} rx={10} fill={C.raised} stroke={C.lineStrong} className="oc-float" />
          <rect x={40} y={30} width={40} height={5} rx={2.5} fill={C.lineStrong} />
          <rect x={40} y={42} width={28} height={5} rx={2.5} fill={C.line} />
          <circle cx={92} cy={66} r={16} fill={C.lime} className="oc-pulse" />
          <path d="M85 66 l5 5 l9 -10" fill="none" stroke={C.limeInk} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === "member" && (
        <>
          <path d="M30 34 h60 v36 a12 12 0 0 1 -12 12 h-36 a12 12 0 0 1 -12 -12z" fill={C.panel} stroke={C.ink} strokeWidth={1.75} />
          <rect x={30} y={58} width={60} height={24} rx={0} fill={C.yes} opacity={0.75} className="oc-fill" />
          <circle cx={60} cy={14} r={7} fill={C.lime} className="oc-drop" />
          <rect x={26} y={26} width={68} height={9} rx={4} fill={C.raised} stroke={C.ink} strokeWidth={1.75} />
        </>
      )}
      {kind === "builder" && (
        <>
          <path d="M34 24 l-18 24 l18 24" fill="none" stroke={C.no} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M86 24 l18 24 l-18 24" fill="none" stroke={C.no} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={48} cy={48} r={7} fill={C.lime} className="oc-pulse" />
          <circle cx={72} cy={48} r={7} fill={C.yes} className="oc-pulse" style={delay(0.7)} />
          <path d="M55 48 h10" stroke={C.ink} strokeWidth={2} className="oc-dash" />
        </>
      )}
    </svg>
  );
}

/** Why Solana: blocks confirming in sequence around a ring. */
export function ChainArt() {
  const blocks = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return { x: 160 + Math.cos(a) * 112, y: 160 + Math.sin(a) * 112, i };
  });
  return (
    <svg viewBox="0 0 320 320" className="h-auto w-full max-w-sm" role="img" aria-label="Transactions confirming in sequence on Solana">
      <circle cx={160} cy={160} r={112} fill="none" stroke={C.line} strokeWidth={1.5} />
      <g className="oc-orbit">
        {blocks.map(({ x, y, i }) => (
          <rect key={i} x={x - 13} y={y - 13} width={26} height={26} rx={6} fill={i % 3 === 0 ? C.lime : C.raised} stroke={i % 3 === 0 ? C.lime : C.lineStrong} strokeWidth={1.5} />
        ))}
      </g>
      <circle cx={160} cy={160} r={58} fill={C.raised} stroke={C.lineStrong} strokeWidth={1.5} />
      <g className="oc-pulse">
        <path d="M166 128 l-24 36 h18 l-6 28 l26 -40 h-18z" fill={C.lime} stroke={C.lime} strokeWidth={2} strokeLinejoin="round" />
      </g>
    </svg>
  );
}
