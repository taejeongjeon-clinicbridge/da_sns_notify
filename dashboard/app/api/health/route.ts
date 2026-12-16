import { NextResponse } from 'next/server';

// 로그인·DB·환경 값 없이 살아 있는지만 답한다. 이 경로만 server/http.ts 의 route()를 거치지 않는다.
export function GET() {
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
