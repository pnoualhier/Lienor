/**
 * Exclusive single-tab lock protecting Matrix Rust Crypto's IndexedDB store.
 * matrix-sdk-crypto-wasm does not allow two browser tabs to open the same
 * IndexeddbCryptoStore concurrently (risk of ratchet corruption).
 */

const LOCK_NAME = 'lienor-matrix-crypto-tab-lock';
const CHANNEL_NAME = 'lienor-matrix-crypto-channel';

export interface TabLockHandle {
  release: () => void;
}

type TakeoverMessage = { type: 'REQUEST_TAKEOVER' | 'TAB_ACTIVE'; tabId: string };

const CURRENT_TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;

let activeChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!activeChannel) {
    activeChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return activeChannel;
}

/**
 * Attempt to acquire the exclusive lock for this tab without blocking forever.
 * Returns a handle if acquired, or null if another tab actively holds the lock.
 */
export async function tryAcquireCryptoTabLock(): Promise<TabLockHandle | null> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return new Promise<TabLockHandle | null>((resolve) => {
      let resolved = false;
      let releaseFn: (() => void) | null = null;

      void navigator.locks.request(
        LOCK_NAME,
        { mode: 'exclusive', ifAvailable: true },
        async (lock) => {
          if (!lock) {
            resolved = true;
            resolve(null);
            return;
          }

          await new Promise<void>((holdResolve) => {
            releaseFn = holdResolve;
            resolved = true;
            resolve({
              release: () => {
                if (releaseFn) {
                  const fn = releaseFn;
                  releaseFn = null;
                  fn();
                }
              },
            });
          });
        },
      ).catch(() => {
        if (!resolved) {
          resolve({ release: () => undefined });
        }
      });
    });
  }

  // Fallback for older browsers without Web Locks API: best-effort BroadcastChannel ping.
  const ch = getChannel();
  if (!ch) {
    return { release: () => undefined };
  }

  const anotherTabAlive = await new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => {
      ch.removeEventListener('message', onMsg);
      resolve(false);
    }, 180);

    const onMsg = (ev: MessageEvent<TakeoverMessage>) => {
      if (ev.data?.type === 'TAB_ACTIVE' && ev.data.tabId !== CURRENT_TAB_ID) {
        window.clearTimeout(timer);
        ch.removeEventListener('message', onMsg);
        resolve(true);
      }
    };
    ch.addEventListener('message', onMsg);
    ch.postMessage({ type: 'REQUEST_TAKEOVER', tabId: CURRENT_TAB_ID } satisfies TakeoverMessage);
  });

  if (anotherTabAlive) {
    return null;
  }

  const responder = (ev: MessageEvent<TakeoverMessage>) => {
    if (ev.data?.type === 'REQUEST_TAKEOVER' && ev.data.tabId !== CURRENT_TAB_ID) {
      ch.postMessage({ type: 'TAB_ACTIVE', tabId: CURRENT_TAB_ID } satisfies TakeoverMessage);
    }
  };
  ch.addEventListener('message', responder);

  return {
    release: () => {
      ch.removeEventListener('message', responder);
    },
  };
}

/** Notify other tabs to release their lock so this tab can take over cleanly. */
export function broadcastTakeoverRequest(): void {
  const ch = getChannel();
  if (ch) {
    ch.postMessage({ type: 'REQUEST_TAKEOVER', tabId: CURRENT_TAB_ID } satisfies TakeoverMessage);
  }
}

/** Subscribe to takeover requests from another tab. */
export function onTakeoverRequested(callback: () => void): () => void {
  const ch = getChannel();
  if (!ch) {
    return () => undefined;
  }
  const handler = (ev: MessageEvent<TakeoverMessage>) => {
    if (ev.data?.type === 'REQUEST_TAKEOVER' && ev.data.tabId !== CURRENT_TAB_ID) {
      callback();
    }
  };
  ch.addEventListener('message', handler);
  return () => ch.removeEventListener('message', handler);
}
