import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./app.css";
import "./pages.css";
import SWRegister from "@/components/SWRegister";
import StatusNotice from "@/components/StatusNotice";
import ClientErrorReporter from "@/components/ClientErrorReporter";
import { APP_VERSION } from "@/lib/config";

export const metadata: Metadata = {
  title: "サロン投稿・カルテ帳",
  description: "ネイルサロンの投稿画像づくり、カルテの要約、スタッフの記録をAIで手伝うアプリ",
  applicationName: "カルテ帳",
  appleWebApp: { capable: true, title: "カルテ帳", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }]
  },
  formatDetection: { telephone: false, email: false, address: false }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FBF7F5" },
    { media: "(prefers-color-scheme: dark)", color: "#1D171F" }
  ]
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&family=Zen+Maru+Gothic:wght@500;700&display=swap"
        />
      </head>
      <body>
        <StatusNotice />
        {children}
        <SWRegister />
        <ClientErrorReporter version={APP_VERSION} />
      </body>
    </html>
  );
}
