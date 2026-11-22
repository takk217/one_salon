import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "サロン投稿・カルテ帳",
    short_name: "カルテ帳",
    description: "ネイルサロンの投稿画像づくり、カルテの要約、スタッフの記録をAIで手伝うアプリ",
    lang: "ja",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#FBF7F5",
    theme_color: "#FBF7F5",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ],
    shortcuts: [
      { name: "カルテ", url: "/#karte" },
      { name: "投稿画像", url: "/#post" },
      { name: "テンプレート", url: "/#tpl" }
    ]
  };
}
