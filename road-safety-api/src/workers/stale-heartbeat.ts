import type { DispatchStore } from '../store/types.js';
import { checkAndBroadcastUnderstaffedGrids, type WsHub } from '../ws.js';

export function startStaleHeartbeatWorker(params: {
  store: DispatchStore;
  wsHub: WsHub;
  intervalMs: number;
  thresholdMs: number;
}): NodeJS.Timeout {
  return setInterval(async () => {
    try {
      const marked = await params.store.markStaleRespondersOffline(
        new Date(),
        params.thresholdMs,
      );
      if (marked.length > 0) {
        await checkAndBroadcastUnderstaffedGrids(params.store, params.wsHub);
      }
    } catch {
      // Non-fatal background sweep
    }
  }, params.intervalMs);
}
