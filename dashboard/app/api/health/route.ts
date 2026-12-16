import { NextResponse } from 'next/server';

// 로그인·DB·환경 값 없이 살아 있는지만 답한다. 감싸개(server/http.ts) 없이 바로 답하는 경로는 이것뿐이다.
export function GET() {
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
