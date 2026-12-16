// 200 이 아닌 성공(구조 문서 5장의 201, 204). 핸들러가 돌려주면 server/http.ts 의 route() 가 푼다.

export class Reply<B extends object | null = object | null> {
  constructor(
    readonly status: 201 | 204,
    readonly body: B,
  ) {}
}

export const created = <B extends object>(body: B): Reply<B> => new Reply(201, body);
export const noContent = (): Reply<null> => new Reply(204, null);
