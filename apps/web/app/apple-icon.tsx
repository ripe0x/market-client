import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#000" }}>
        <svg width="110" height="110" viewBox="0 0 22 22">
          <rect x="1" y="1" width="20" height="20" fill="none" stroke="#fff" strokeWidth="2" />
          <line x1="1" y1="21" x2="21" y2="1" stroke="#fff" strokeWidth="2" />
        </svg>
      </div>
    ),
    size,
  );
}
