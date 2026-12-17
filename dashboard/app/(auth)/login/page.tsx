import type { Metadata } from 'next';
import { TemporaryAccessForm } from '@/components/temporary-access-form';
import { DevLoginForm } from '@/components/dev-login-form';
import { Button } from '@/components/ui/button';
import { isLocalAuthEnabled, loadAppConfig, temporaryAccess } from '@/lib/config';
import { safeNextPath } from '@/server/auth-web';
import { loginErrorMessage } from './messages';

export const metadata: Metadata = { title: '로그인' };

type QueryValue = string | string[] | undefined;

interface LoginPageProps {
  searchParams: Promise<{ next?: QueryValue; error?: QueryValue }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  // 설정보다 먼저 기다린다. 빌드 때는 여기서 멈추므로 운영 설정이 없어도 빌드된다.
  const { next, error } = await searchParams;
  const { allowedEmailDomain } = loadAppConfig();
  const temporary = !!temporaryAccess();
  const nextPath = safeNextPath(single(next));
  const errorMessage = loginErrorMessage(single(error), allowedEmailDomain);

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted p-4">
      <div className="w-full max-w-sm space-y-6 break-keep rounded-lg border bg-card p-8 text-card-foreground shadow-sm">
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">고객 인입·예약·매출</h1>
          <p className="text-sm text-muted-foreground">{temporary ? 'Google 계정 없이 접속할 수 있습니다. 접속은 8시간 유지됩니다.' : '회사 Google 계정으로 로그인합니다.'}</p>
        </div>
        {errorMessage && (
          <p role="alert" className="rounded-md border border-destructive/50 px-3 py-2 text-sm text-red-700">
            {errorMessage}
          </p>
        )}
        {temporary ? <TemporaryAccessForm next={nextPath} /> : isLocalAuthEnabled() ? (
          <section className="space-y-4">
            <h2 className="text-sm font-medium">로컬 개발용 로그인</h2>
            <DevLoginForm next={nextPath} defaultEmail={`dev@${allowedEmailDomain}`} />
          </section>
        ) : (
          <Button asChild className="w-full">
            {/* 다른 사이트로 넘어가는 API 경로라 next/link 를 쓰지 않는다. */}
            <a href={`/api/auth/login?next=${encodeURIComponent(nextPath)}`}>Google로 로그인</a>
          </Button>
        )}
      </div>
    </main>
  );
}

/** 같은 이름이 여러 번 온 값은 없는 것으로 본다. */
function single(value: QueryValue): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
