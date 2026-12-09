import type { Metadata } from "next";
import { Hanken_Grotesk } from "next/font/google";
import "./globals.css";

const ui = Hanken_Grotesk({
  variable: "--font-ui",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NB3 Layer Editor",
  description: "Split, isolate, and edit images as registered layers with Nano Banana 3.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${ui.variable} h-full antialiased`}
    >
      <body className="h-full">{children}</body>
    </html>
  );
}
