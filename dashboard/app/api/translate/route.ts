import { translationSchema } from '@/domain/schemas/translate';
import { translate, translationUsage } from '@/server/handlers/translate';
import { route } from '@/server/http';

export const POST = route('counselor', translationSchema, (_, input) => translate(input));
export const GET = route('counselor', null, () => translationUsage());
