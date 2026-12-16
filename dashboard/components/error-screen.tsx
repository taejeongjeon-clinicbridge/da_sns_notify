import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';

interface ErrorScreenProps {
  title: string;
  detail: string;
  action?: ReactNode;
}

/** 404 와 오류 화면의 틀. 오류의 글에는 이름이나 접속 정보가 들 수 있어 오류를 받는 값을 두지 않는다. */
export function ErrorScreen({ title, detail, action }: ErrorScreenProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 break-keep p-4 text-center">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-muted-foreground">{detail}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {action}
        {/* next/link 는 화면을 새로 받지 않아 오류 화면에서 눌러도 풀리지 않는다(/analytics 에서는 아무 일도 없다). */}
        <a href="/analytics" className={buttonVariants({ variant: 'outline' })}>
          분석으로 가기
        </a>
      </div>
    </main>
  );
}
