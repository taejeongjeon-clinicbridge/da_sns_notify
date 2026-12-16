// 브라우저에서 세션을 다루는 요청(구조 문서 4-1). 화면이 무엇을 할지는 components/ 가 정한다.

const REFRESH_AT_KEY = 'mbx_refresh_at';
const RETRY_BLOCK_MS = 10_000;

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** 204 만 성공이다. 다른 상태와 네트워크 오류는 false 이고, 던지지 않는다. */
export async function postNoContent(url: string, body?: unknown, fetchImpl: FetchLike = fetch): Promise<boolean> {
  const init: RequestInit =
    body === undefined
      ? { method: 'POST' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  try {
    return (await fetchImpl(url, init)).status === 204;
  } catch {
    return false;
  }
}

export interface RefresherDeps {
  /** 갱신 요청. 성공하면 true. 던지지 않는다. */
  post: () => Promise<boolean>;
  storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  now: () => number;
}

/**
 * 한 탭의 갱신. 진행 중인 것이 있으면 거기에 붙고, 없을 때만 시각을 보고 새로 시작한다.
 * 이 순서를 바꾸면 Strict Mode 의 두 번째 effect 가 방금 적은 시각을 보고 갱신 중에 로그인 화면으로 보낸다.
 */
export function createRefresher({ post, storage, now }: RefresherDeps): () => Promise<boolean> {
  let inflight: Promise<boolean> | null = null;
  const markTime = () => storage().setItem(REFRESH_AT_KEY, String(now()));

  return () => {
    if (inflight) return inflight;
    if (now() - Number(storage().getItem(REFRESH_AT_KEY)) < RETRY_BLOCK_MS) return Promise.resolve(false);

    markTime();
    inflight = post()
      .then((refreshed) => {
        // 답이 온 때부터 다시 잰다. 시작한 때만 적으면 10초 넘게 걸린 갱신은 막히지 않고 되풀이된다.
        markTime();
        return refreshed;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };
}

/** 이 탭의 갱신. 성공하면 true. 실패했거나 10초 안에 되풀이되면 false. */
export const refreshOnce = createRefresher({
  post: () => postNoContent('/api/auth/refresh'),
  storage: () => sessionStorage,
  now: () => Date.now(),
});

/** 로그인 화면으로 보낸다. 만료된 화면을 기록에 남기지 않는다. 남기면 로그인 화면에서 뒤로 갈 때 다시 튕긴다. */
export function goToLogin(location: Pick<Location, 'pathname' | 'search' | 'replace'> = window.location): void {
  location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
}
