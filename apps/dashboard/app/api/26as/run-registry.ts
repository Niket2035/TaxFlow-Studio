const activeRuns = new Map<string, AbortController>();

export function registerRun(runId: string, controller: AbortController) {
  if (activeRuns.has(runId)) return false;
  activeRuns.set(runId, controller);
  return true;
}

export function stopRun(runId: string) {
  const controller = activeRuns.get(runId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function unregisterRun(runId: string, controller: AbortController) {
  if (activeRuns.get(runId) === controller) activeRuns.delete(runId);
}
