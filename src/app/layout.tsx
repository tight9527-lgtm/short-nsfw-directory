import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DramaFlow Studio · AI 短剧工作流无限画布引擎",
  description:
    "强类型 DAG 编排、@角色资产圣经、非破坏性分支对比、Agent 导演控画布与双模 ComfyUI/Sandbox 执行引擎",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="antialiased selection:bg-violet-500/30 selection:text-violet-100">
        {children}
      </body>
    </html>
  );
}
