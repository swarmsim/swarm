import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { detectLanguage, setLanguage } from "./i18n.ts";

setLanguage(detectLanguage());
createRoot(document.getElementById("root")!).render(<App />);
