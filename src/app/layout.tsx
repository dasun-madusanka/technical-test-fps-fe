import type { Metadata, Viewport } from "next";
import "./globals.css";
import { GAME_NAME, GAME_DESCRIPTION } from "@/lib/brand";

export const metadata: Metadata = {
  title: { default: `${GAME_NAME} — Browser Arena Shooter`, template: `%s · ${GAME_NAME}` },
  description: GAME_DESCRIPTION,
  applicationName: GAME_NAME,
};

export const viewport: Viewport = {
  themeColor: "#07090d",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
