import type { Role } from '@/lib/auth/identity';
import type { Ctx } from '@/server/http';

export function meHandler(ctx: Ctx): {
  user: { id: string; email: string; name: string | null; role: Role };
  serverTime: string;
} {
  const { userId, email, name, role } = ctx.identity;
  return { user: { id: userId, email, name, role }, serverTime: ctx.now.toISOString() };
}
