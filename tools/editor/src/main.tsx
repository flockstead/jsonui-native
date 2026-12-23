import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { EMBED } from "./embed-bridge.ts";
import { TranslatePage } from "./TranslatePage.tsx";
import "./admin-look.css";

// 管理画面に埋め込んだときの見た目（#1302）。印の下だけに admin-look.css が効く。
if (EMBED?.look === "admin") document.documentElement.dataset.look = "admin";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      {EMBED?.translate === "open" && EMBED.hosting ? <TranslatePage /> : <App />}
    </StrictMode>,
  );
}
