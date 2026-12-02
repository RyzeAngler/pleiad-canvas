import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
  RouterProvider,
} from "react-router-dom";
import "./shared/styles/global.css";
import { App } from "./app/App";

const router = createBrowserRouter(
  createRoutesFromElements(
    <>
      <Route path="/" element={<App />} />
      <Route path="/intro" element={<App />} />
      <Route path="/projects/:projectId" element={<App />} />
      <Route
        path="/projects/:projectId/assets/:assetId/versions/:versionId"
        element={<App />}
      />
      <Route path="/admin/models" element={<App />} />
    </>,
  ),
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
