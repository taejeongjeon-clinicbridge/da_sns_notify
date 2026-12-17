// 화면의 모든 데이터 요청이 지나는 곳(구조 문서 4-1). /api/auth/** 와 /api/dev/login 만 session.ts 의 postNoContent 를 쓴다.

import { goToLogin, refreshOnce } from './session';

const NETWORK_MESSAGE = '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.';
const INTERNAL_MESSAGE = '서버 오류가 발생했습니다.';

/** 화면이 보는 오류. code 는 서버의 code(구조 문서 5장)이거나, 답을 받지 못했으면 NETWORK(status 0)다. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  refresh: () => Promise<boolean>;
  goToLogin: () => void;
}

type SendMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Api {
  /** query 는 주소에 남는다. 이름·전화번호·폼 글을 넣지 않는다. undefined 는 뺀다. */
  get<T>(path: string, query?: Record<string, string | undefined>): Promise<T>;
  /** 204 면 null. FormData 의 content-type 은 브라우저가 정한다. */
  send<T>(method: SendMethod, path: string, body?: unknown): Promise<T>;
  sendWithStatus<T>(method: SendMethod, path: string, body?: unknown): Promise<{ status: number; body: T }>;
}

function withQuery(path: string, query: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, value);
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

/** JSON 이 아니면 undefined(JSON 에는 없는 값이다). */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** 요청을 보내거나 답을 읽다가 끊기면 NETWORK 로 바꿔 던진다. */
async function received<T>(pending: Promise<T>): Promise<T> {
  try {
    return await pending;
  } catch {
    throw new ApiError('NETWORK', 0, NETWORK_MESSAGE);
  }
}

/** 서버의 오류 모양(구조 문서 5장). 앞단(프록시)이 만든 답은 이 모양이 아니다. */
type MaybeErrorBody = { error?: { code?: unknown; message?: string; fields?: Record<string, string> | null } } | null | undefined;

function toApiError(status: number, body: unknown): ApiError {
  const error = (body as MaybeErrorBody)?.error;
  if (typeof error?.code !== 'string') return new ApiError('INTERNAL', status, INTERNAL_MESSAGE);
  return new ApiError(error.code, status, error.message ?? INTERNAL_MESSAGE, error.fields ?? {});
}

export function createApi(deps: ApiDeps): Api {
  async function request<T>(url: string, init: RequestInit): Promise<{ status: number; body: T }> {
    let res = await received(deps.fetch(url, init));
    if (res.status === 401) {
      // 결과를 보지 않는다. refreshOnce 의 false 에는 "10초 안에 이미 갱신했다"도 들어 있다.
      // 401 은 핸들러가 돌기 전에 나므로 POST 도 다시 보내도 된다.
      await deps.refresh();
      res = await received(deps.fetch(url, init));
      if (res.status === 401) deps.goToLogin();
    }
    if (res.status === 204) return { status: res.status, body: null as T };

    const body = parseJson(await received(res.text()));
    if (!res.ok || body === undefined) throw toApiError(res.status, body);
    return { status: res.status, body: body as T };
  }

  function sendWithStatus<T>(method: SendMethod, path: string, body?: unknown) {
    if (body === undefined) return request<T>(path, { method });
    if (body instanceof FormData) return request<T>(path, { method, body });
    return request<T>(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  };

  return {
    get: async <T>(path: string, query = {}) => (await request<T>(withQuery(path, query), { method: 'GET' })).body,
    send: async <T>(method: SendMethod, path: string, body?: unknown) =>
      (await sendWithStatus<T>(method, path, body)).body,
    sendWithStatus,
  };
}

export const api: Api = createApi({
  // 감싸서 넘긴다. 브라우저의 fetch 는 다른 객체의 메서드로 부르면 Illegal invocation 을 던진다.
  fetch: (url, init) => fetch(url, init),
  refresh: refreshOnce,
  goToLogin: () => goToLogin(),
});
