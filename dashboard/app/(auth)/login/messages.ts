// 로그인 콜백이 /login?error=<이유> 로 넘기는 이유와 화면 글.

export type LoginError = 'state' | 'denied' | 'forbidden' | 'failed';

/** 모르는 값은 null. 주소의 글을 화면에 옮기지 않는다. */
export function loginErrorMessage(error: string | undefined, allowedEmailDomain: string): string | null {
  switch (error as LoginError | undefined) {
    case 'state':
      return '로그인 요청이 만료되었습니다. 다시 시도해 주세요.';
    case 'denied':
      return `회사 계정(@${allowedEmailDomain})만 로그인할 수 있습니다.`;
    case 'forbidden':
      return `이 계정으로는 사용할 수 없습니다. 회사 계정(@${allowedEmailDomain})으로 로그인해 주세요.`;
    case 'failed':
      return '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    default:
      return null;
  }
}
