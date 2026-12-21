import { useMemo } from "react";
import { RouterProvider } from "react-router-dom";
import { AppProviders } from "./providers";
import { createAppRouter } from "./router";

type AppRouter = ReturnType<typeof createAppRouter>;

interface AppProps {
  router?: AppRouter;
}

export function App({ router }: AppProps) {
  const activeRouter = useMemo(() => router ?? createAppRouter(), [router]);

  return (
    <AppProviders>
      <RouterProvider router={activeRouter} />
    </AppProviders>
  );
}

export type { AppRouter };
