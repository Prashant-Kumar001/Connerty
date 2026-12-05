import { createBrowserRouter, Navigate } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { AuthLayout } from "@/pages/auth/AuthLayout";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { GuestOnly, RequireAuth, RequireRole } from "./guards";

/** Each page loads on demand so the first screen stays small. */
const page = <T extends Record<string, unknown>>(
  load: () => Promise<T>,
  name: keyof T,
) => ({
  lazy: async () => ({
    Component: (await load())[name] as React.ComponentType,
  }),
});
const lazyDefault = (
  load: () => Promise<{ default: React.ComponentType }>,
) => ({
  lazy: async () => ({ Component: (await load()).default }),
});

export const router = createBrowserRouter([
  {
    element: <GuestOnly />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          {
            path: "/login",
            ...page(() => import("@/pages/auth/LoginPage"), "LoginPage"),
          },
          {
            path: "/register",
            ...page(() => import("@/pages/auth/RegisterPage"), "RegisterPage"),
          },
          {
            path: "/forgot-password",
            ...page(
              () => import("@/pages/auth/ForgotPasswordPage"),
              "ForgotPasswordPage",
            ),
          },
          {
            path: "/reset-password",
            ...page(
              () => import("@/pages/auth/ResetPasswordPage"),
              "ResetPasswordPage",
            ),
          },
        ],
      },
    ],
  },
  // Email links work whether or not you're signed in.
  {
    element: <AuthLayout />,
    children: [
      {
        path: "/verify-email",
        ...page(
          () => import("@/pages/auth/VerifyEmailPage"),
          "VerifyEmailPage",
        ),
      },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, ...lazyDefault(() => import("@/pages/HomePage")) },
          {
            path: "explore",
            ...lazyDefault(() => import("@/pages/ExplorePage")),
          },
          { path: "reels", ...lazyDefault(() => import("@/pages/ReelsPage")) },
          {
            path: "notifications",
            ...lazyDefault(() => import("@/pages/NotificationsPage")),
          },
          {
            path: "messages",
            ...lazyDefault(() => import("@/pages/messages/MessagesPage")),
          },
          {
            path: "messages/:conversationId",
            ...lazyDefault(() => import("@/pages/messages/MessagesPage")),
          },
          {
            path: "bookmarks",
            ...lazyDefault(() => import("@/pages/BookmarksPage")),
          },
          {
            path: "settings",
            ...lazyDefault(() => import("@/pages/SettingsPage")),
          },
          {
            path: "admin",
            element: <RequireRole roles={["admin", "moderator"]} />,
            children: [
              {
                ...lazyDefault(() => import("@/pages/admin/AdminLayout")),
                children: [
                  {
                    index: true,
                    ...lazyDefault(() => import("@/pages/admin/OverviewPage")),
                  },
                  {
                    path: "users",
                    ...lazyDefault(() => import("@/pages/admin/UsersPage")),
                  },
                  {
                    path: "posts",
                    ...lazyDefault(() => import("@/pages/admin/PostsPage")),
                  },
                  {
                    path: "reports",
                    ...lazyDefault(() => import("@/pages/admin/ReportsPage")),
                  },
                  // The audit log is administrator-only; moderators get "not found".
                  {
                    element: <RequireRole roles={["admin"]} />,
                    children: [
                      {
                        path: "audit",
                        ...lazyDefault(() => import("@/pages/admin/AuditPage")),
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            path: "post/:postId",
            ...lazyDefault(() => import("@/pages/PostPage")),
          },
          // Must stay after every fixed path: it matches any single segment.
          {
            path: ":username",
            ...lazyDefault(() => import("@/pages/ProfilePage")),
          },
          {
            path: ":username/followers",
            ...lazyDefault(() => import("@/pages/FollowListPage")),
          },
          {
            path: ":username/following",
            ...lazyDefault(() => import("@/pages/FollowListPage")),
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
  { path: "/home", element: <Navigate to="/" replace /> },
  { path: "*", element: <NotFoundPage /> },
]);
