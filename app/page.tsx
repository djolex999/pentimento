"use client";

import dynamic from "next/dynamic";

// react-konva reads browser APIs when it is imported, so load the editor on
// the client only.
const Editor = dynamic(
  () => import("@/components/Editor").then((module) => module.Editor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-dvh items-center justify-center bg-app">
        <p role="status" className="text-sm font-medium text-dim">
          Loading editor…
        </p>
      </div>
    ),
  },
);

export default function Home() {
  return <Editor />;
}
