// 모든 API 경로의 감싸개(구조 문서 4-1, 5장).
// route(): 신원 → Origin → 권한 → 입력 검증 → 핸들러. publicRoute(): 신원 확인 없이 fn 만 부른다.
// 둘 다 던져진 것을 오류 형식으로 바꾸고 로그를 한 줄 남긴다. CORS 헤더는 어디에도 달지 않는다.

import { z } from 'zod';
import { getDb, prepareDevReservations, type Db } from '@/db/client';
import { identityFrom, type Identity, type Role } from '@/lib/auth/identity';
import { loadAppConfig } from '@/lib/config';
import { log, type Logger } from '@/lib/log';
import { AppError, appError, toErrorBody, type ErrorCode } from './errors';
import { Reply } from './reply';

// fields 로 나가는 zod 의 기본 글을 한국어로 바꾼다. 스키마에 직접 적은 글은 그대로 앞선다.
z.config(z.locales.ko());

export interface Ctx {
  identity: Identity;
  db: Db;
  now: Date;
}
/**
 * 핸들러는 객체(200)나 Reply(201, 204)를 돌려준다. typecheck 에서 걸리는 것: return 을 빠뜨린 핸들러(동기·비동기, then),
 * Response 를 돌려주는 핸들러(bodyUsed).
 */
export type Output = object & { then?: never; bodyUsed?: never };
export type Handler<I, O extends Output> = (ctx: Ctx, input: I) => Promise<O> | O;
export interface RouteOptions {
  readBody?: (req: Request) => Promise<object>;
}

export type Segment = { params: Promise<Record<string, string>> };
/** 시험에서 RouteFn 을 직접 부를 때의 둘째 인자. */
export const EMPTY_SEGMENT: Segment = { params: Promise.resolve({}) };
/** seg 를 `?` 로 적으면 next build 가 실패한다(Next 15 의 경로 함수 타입 검사). */
export type RouteFn = (req: Request, seg: Segment) => Promise<Response>;

export interface RouteDeps {
  identityFrom: (req: Request) => Promise<Identity>;
  getDb: () => Db;
  now: () => Date;
  appOrigin: () => string;
  logger: Logger;
}

const defaultDeps: RouteDeps = {
  identityFrom: (req) => identityFrom(req),
  getDb,
  now: () => new Date(),
  appOrigin: () => loadAppConfig().appOrigin,
  logger: log,
};

/** 입력을 본문이 아니라 쿼리에서 읽는 메서드. */
const QUERY_METHODS = new Set(['GET', 'HEAD', 'DELETE']);

export function assertSameOrigin(req: Request, appOrigin: string): void {
  if (req.headers.get('origin') !== appOrigin) throw appError('FORBIDDEN');
}

export function createRouteKit(deps: Partial<RouteDeps> = {}): {
  route<I, O extends Output>(minRole: Role, schema: z.ZodType<I> | null, handler: Handler<I, O>, options?: RouteOptions): RouteFn;
  publicRoute(fn: RouteFn): RouteFn;
} {
  const d: RouteDeps = { ...defaultDeps, ...deps };

  /** work 를 부르고, 던져진 것을 응답으로 바꾸고, no-store 를 채우고, 로그 한 줄을 남긴다. */
  async function respond(req: Request, work: (onIdentity: (identity: Identity) => void) => Promise<Response>) {
    const startedAt = performance.now();
    let userId: string | undefined;
    let code: ErrorCode | undefined;
    let res: Response;
    try {
      res = withNoStore(
        await work((identity) => {
          userId = identity.userId;
        }),
      );
    } catch (err) {
      // 오류 글에는 이름·이메일이 들 수 있다. 응답과 로그 줄에는 code 만 나간다.
      if (!(err instanceof AppError)) d.logger.debugError(err);
      const { status, body } = toErrorBody(err);
      code = body.error.code;
      res = withNoStore(Response.json(body, { status }));
      if (err instanceof AppError && err.retryAfterSec !== undefined) {
        res.headers.set('retry-after', String(err.retryAfterSec));
      }
    }

    d.logger[res.status >= 500 ? 'error' : 'info']({
      route: new URL(req.url).pathname,
      method: req.method,
      status: res.status,
      ms: Math.round(performance.now() - startedAt),
      ...(userId !== undefined && { userId }),
      ...(code !== undefined && { code }),
    });
    return res;
  }

  return {
    route: (minRole, schema, handler, options) => (req, seg) =>
      respond(req, async (onIdentity) => {
        const identity = await d.identityFrom(req);
        onIdentity(identity);
        if (identity.via === 'cookie' && req.method !== 'GET') assertSameOrigin(req, d.appOrigin());
        if (minRole === 'admin' && identity.role !== 'admin') throw appError('FORBIDDEN');

        const input = await readInput(req, seg, schema, options?.readBody);
        const db = d.getDb();
        if (d.getDb === getDb) await prepareDevReservations(db);
        const output = await handler({ identity, db, now: d.now() }, input);
        // 그대로 두면 상태와 본문이 버려지고 200 `{}` 가 나간다. 이 글은 debugError 로만 나온다.
        if (output instanceof Response) {
          throw new Error('핸들러가 Response 를 돌려줬다. server/reply.ts 의 created(body) 나 noContent() 를 쓴다.');
        }
        if (!(output instanceof Reply)) return Response.json(output);
        const { status, body } = output;
        return body === null ? new Response(null, { status }) : Response.json(body, { status });
      }),
    publicRoute: (fn) => (req, seg) => respond(req, () => fn(req, seg)),
  };
}

export const { route, publicRoute } = createRouteKit();

/** 쿼리나 본문에 경로의 값을 덮어 합쳐 검증한다. schema 가 null 이면 아무것도 읽지 않는다. */
async function readInput<I>(
  req: Request,
  seg: Segment,
  schema: z.ZodType<I> | null,
  readBody = readJsonObject,
): Promise<I> {
  if (schema === null) return undefined as I;
  const raw = QUERY_METHODS.has(req.method)
    ? Object.fromEntries(new URL(req.url).searchParams)
    : await readBody(req);
  return parseInput(schema, { ...raw, ...(await seg.params) });
}

export async function readMultipartForm(req: Request, maxBytes: number, sizeMessage: string): Promise<FormData> {
  const contentType = req.headers.get('content-type');
  const invalidForm = () => appError('VALIDATION', '파일 전송 형식을 확인해 주세요.');
  if (!contentType || !/^multipart\/form-data\s*;/i.test(contentType) || !req.body) throw invalidForm();

  const length = req.headers.get('content-length');
  if (length !== null && Number(length) > maxBytes) throw appError('VALIDATION', sizeMessage);

  const chunks: Uint8Array[] = [];
  const reader = req.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw appError('VALIDATION', sizeMessage);
      }
      if (value.length) chunks.push(value);
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw invalidForm();
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
  } catch {
    throw invalidForm();
  }
}

/** 본문을 JSON 객체로 읽는다. JSON 이 아니거나 객체가 아니면 VALIDATION. 안의 모양은 parseInput 이 본다. */
export async function readJsonObject(req: Request): Promise<object> {
  const text = await req.text();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw appError('VALIDATION');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw appError('VALIDATION');
  return value;
}

/** 틀리면 항목마다 첫 글을 fields 에 모아 VALIDATION 으로 던진다. 키는 path 를 점으로 이은 것, path 가 없으면(모르는 키) `_`. */
export function parseInput<I>(schema: z.ZodType<I>, raw: unknown): I {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;

  const fields = new Map<string, string>();
  for (const issue of parsed.error.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields.has(key)) fields.set(key, issue.message);
  }
  throw appError('VALIDATION', undefined, Object.fromEntries(fields));
}

/** Cache-Control 이 없으면 no-store 를 단다. Response.redirect 처럼 헤더가 잠긴 응답은 새로 만든다. */
function withNoStore(res: Response): Response {
  if (res.headers.has('cache-control')) return res;
  try {
    res.headers.set('cache-control', 'no-store');
    return res;
  } catch {
    const headers = new Headers(res.headers);
    headers.set('cache-control', 'no-store');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
}
