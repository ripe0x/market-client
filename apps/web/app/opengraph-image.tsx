import { ImageResponse } from "next/og";

export const alt = "Market";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#000",
          color: "#fff",
        }}
      >
        <svg width="96" height="96" viewBox="0 0 22 22">
          <rect x="1" y="1" width="20" height="20" fill="none" stroke="#fff" strokeWidth="2" />
          <line x1="1" y1="21" x2="21" y2="1" stroke="#fff" strokeWidth="2" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 150, fontWeight: 800, letterSpacing: -4, lineHeight: 1 }}>Market</div>
          <div style={{ fontSize: 40, color: "#7a7a7a", marginTop: 24 }}>Trade ERC721 NFTs for ETH on the Market protocol.</div>
        </div>
      </div>
    ),
    size,
  );
}
