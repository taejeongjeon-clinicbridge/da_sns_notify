'use client';

import { ErrorScreen } from '@/components/error-screen';
import { Button } from '@/components/ui/button';

/** 넘어오는 error 를 받지 않는다. 오류의 글을 그리거나 console 에 남기지 않기 위해서다. */
export default function ErrorPage() {
  return (
    <ErrorScreen
      title="화면을 열지 못했습니다."
      detail="서버 오류가 발생했습니다. 잠시 뒤 다시 시도하세요."
      action={
        // layout 이 던진 오류는 reset() 으로 풀리지 않아 화면을 통째로 다시 연다.
        <Button type="button" onClick={() => window.location.reload()}>
          다시 시도
        </Button>
      }
    />
  );
}
