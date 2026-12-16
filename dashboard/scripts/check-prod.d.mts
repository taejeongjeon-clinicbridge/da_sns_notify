export declare const FORBIDDEN_NEEDLES: string[];
export declare function findForbidden(rootDir: string, needles: string[]): Promise<Array<{ file: string; needle: string }>>;
