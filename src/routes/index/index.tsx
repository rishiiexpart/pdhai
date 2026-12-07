import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/index/")({
  beforeLoad: ({ location }) => {
    if (location.pathname === "/index" || location.pathname === "/index/") {
      throw redirect({ to: "/" });
    }
  },
  component: () => null,
});
