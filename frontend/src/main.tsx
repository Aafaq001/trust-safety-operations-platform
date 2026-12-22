import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createAppRouter } from "./app/router";
import "./styles/global.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Unable to find the root element.");
}

const router = createAppRouter();

createRoot(rootElement).render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
);
