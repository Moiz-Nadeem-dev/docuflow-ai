import { MotionConfig } from "framer-motion"
import { createElement, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { createBrowserRouter, Navigate } from "react-router"
import { RouterProvider } from "react-router/dom"
import "./index.css"
import { LoadingScreen } from "./components/common/loading-screen"
import { AuthProvider } from "./contexts/AuthContext"
import { SiteLayout } from "./layouts/site-layout"
import { applyPageMeta } from "./lib/page-meta"
import { RECORDS, type RecordKind } from "./lib/records"
import { ThemeProvider } from "./lib/theme"
import Landing from "./pages/landing"
import { NotFound, Privacy, RouteError, Terms } from "./pages/static-pages"
import { GuestRoute, ProtectedRoute } from "./routes/guards"

const page = (load: () => Promise<{ default: React.ComponentType }>) => async () => ({ Component: (await load()).default })
/** A list, a form for a new record where one can be added by hand, and a page for each record. */
const records = (kind: RecordKind) => {
  const { path, canCreate } = RECORDS[kind]
  return [
    { path, lazy: async () => ({ element: createElement((await import("./pages/app/records")).RecordsPage, { key: kind, kind }) }) },
    ...(canCreate ? [{ path: `${path}/new`, lazy: async () => ({ element: createElement((await import("./pages/app/record")).NewRecordPage, { key: kind, kind }) }) }] : []),
    { path: `${path}/:recordId`, lazy: async () => ({ element: createElement((await import("./pages/app/record")).RecordPage, { key: kind, kind }) }) },
  ]
}
const loading = <LoadingScreen label="Loading" />

const router = createBrowserRouter([
  {
    element: <SiteLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Landing /> },
      { path: "privacy", element: <Privacy /> },
      { path: "terms", element: <Terms /> },
      { path: "get-started", element: <Navigate to="/register" replace /> },
      { path: "*", element: <NotFound /> },
    ],
  },
  {
    lazy: async () => ({ Component: (await import("./layouts/auth-layout")).AuthLayout }),
    errorElement: <RouteError />,
    hydrateFallbackElement: loading,
    children: [
      {
        element: <GuestRoute />,
        children: [
          { path: "login", lazy: page(() => import("./pages/auth/login")) },
          { path: "register", lazy: page(() => import("./pages/auth/register")) },
          { path: "forgot-password", lazy: page(() => import("./pages/auth/forgot-password")) },
        ],
      },
      // Not under GuestRoute: a reset link signs the user in before they arrive.
      { path: "reset-password", lazy: page(() => import("./pages/auth/reset-password")) },
    ],
  },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteError />,
    hydrateFallbackElement: loading,
    children: [
      {
        lazy: async () => ({ Component: (await import("./layouts/app-layout")).AppLayout }),
        children: [
          { path: "dashboard", lazy: page(() => import("./pages/app/dashboard")) },
          { path: "documents", lazy: page(() => import("./pages/app/documents")) },
          { path: "documents/:documentId", lazy: page(() => import("./pages/app/document")) },
          { path: "settings/:section?", lazy: page(() => import("./pages/app/settings")) },
          ...records("invoice"),
          ...records("receipt"),
          ...records("purchase_order"),
          ...records("expense"),
          ...records("general"),
          { path: "duplicates", lazy: page(() => import("./pages/app/duplicates")) },
          { path: "duplicates/:resultId", lazy: page(() => import("./pages/app/compare")) },
          { path: "assistant", lazy: page(() => import("./pages/app/assistant")) },
          { path: "exports", lazy: page(() => import("./pages/app/exports")) },
          { path: "analytics", lazy: page(() => import("./pages/app/analytics")) },
        ],
      },
    ],
  },
  {
    path: "demo",
    lazy: async () => ({ Component: (await import("./layouts/demo-layout")).DemoLayout }),
    errorElement: <RouteError />,
    hydrateFallbackElement: loading,
    children: [
      { index: true, lazy: page(() => import("./pages/demo-overview")) },
      { path: "documents", lazy: page(() => import("./pages/demo-documents")) },
      { path: "activity", lazy: page(() => import("./pages/demo-activity")) },
      { path: "*", element: <NotFound /> },
    ],
  },
])

applyPageMeta(router.state.location.pathname)
router.subscribe(({ location }) => applyPageMeta(location.pathname))

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </MotionConfig>
    </ThemeProvider>
  </StrictMode>,
)
