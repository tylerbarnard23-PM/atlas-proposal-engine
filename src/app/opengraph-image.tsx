import { ImageResponse } from "next/og";

// #123: the link-preview image. Public product text only, never anything from a workspace.
export const alt = "Stratovell: from a client's goals and holdings to a proposal the advisor approves";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#0B1A2E", color: "white" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ width: 56, height: 56, borderRadius: 10, background: "#14284A", color: "#E6CE8A", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34 }}>S</div>
          <div style={{ fontSize: 36 }}>Stratovell</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 64, lineHeight: 1.1 }}>From a client&apos;s goals and holdings to a proposal you approve.</div>
          <div style={{ fontSize: 30, color: "#C9D3E1" }}>Review goals and holdings · consider Claude&apos;s proposed allocation · issue an advisor-approved proposal</div>
        </div>
        <div style={{ fontSize: 24, color: "#E6CE8A" }}>Try a sample proposal with a fictional household</div>
      </div>
    ),
    size
  );
}
