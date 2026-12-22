import { RouterProvider } from "react-router-dom";
import { AppProviders } from "./providers";
import type { createAppRouter } from "./router";

export type AppRouter = ReturnType<typeof createAppRouter>;

interface AppProps {
  router: AppRouter;
}

export function App({ router }: AppProps) {
  return (
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
