import React from "react";
import ReactDOM from "react-dom/client";
import "reactflow/dist/style.css";
import "./styles.css";
import { App } from "./App";
import { TrayApp } from "./tray/TrayApp";

const isTray = window.location.hash.replace(/^#/, "") === "tray";
if (isTray) {
  document.body.classList.add("tray");
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isTray ? <TrayApp /> : <App />}</React.StrictMode>,
);
