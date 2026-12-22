type UnauthorizedListener = (generation: number) => void;

const listeners = new Set<UnauthorizedListener>();
let authGeneration = 0;

export function getAuthGeneration(): number {
  return authGeneration;
}

export function advanceAuthGeneration(): number {
  authGeneration += 1;
  return authGeneration;
}

export function subscribeToUnauthorized(
  listener: UnauthorizedListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyUnauthorized(generation: number): void {
  for (const listener of [...listeners]) {
    try {
      listener(generation);
    } catch {
      // Listener failures must not mask the original API error.
    }
  }
}
