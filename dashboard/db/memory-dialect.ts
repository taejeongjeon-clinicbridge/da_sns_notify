import { PGliteDialect, PGliteDriver, type PGliteDialectConfig } from 'kysely';

export class MemoryDialect extends PGliteDialect {
  constructor(private readonly config: PGliteDialectConfig) {
    super(config);
  }

  override createDriver(): PGliteDriver {
    return new MemoryDriver(this.config);
  }
}

// PGlite는 연결 하나를 공유한다. 트랜잭션이 끝나기 전까지 다른 요청이 그 연결을 쓰지 않게 한다.
class MemoryDriver extends PGliteDriver {
  private available = Promise.resolve();
  private release: (() => void) | undefined;

  override async acquireConnection() {
    const connection = await super.acquireConnection();
    const previous = this.available;
    const { promise, resolve } = Promise.withResolvers<void>();
    this.available = promise;
    await previous;
    this.release = resolve;
    return connection;
  }

  override async releaseConnection(): Promise<void> {
    this.release?.();
    this.release = undefined;
  }
}
