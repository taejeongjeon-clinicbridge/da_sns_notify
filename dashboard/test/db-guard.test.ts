import { describe, expect, it } from 'vitest';
import { assertTestDatabaseUrl, DEFAULT_TEST_DATABASE_URL } from './db-guard';

describe('assertTestDatabaseUrl', () => {
  it('passes a local database whose name ends with _test', () => {
    expect(() => assertTestDatabaseUrl(DEFAULT_TEST_DATABASE_URL)).not.toThrow();
    expect(() => assertTestDatabaseUrl('postgres://u:p@127.0.0.1:5432/x_test')).not.toThrow();
    expect(() => assertTestDatabaseUrl('postgresql://u:p@localhost:5432/x_test')).not.toThrow();
  });

  it('throws for a non-test name, a remote host or a value that is not a URL', () => {
    expect(() => assertTestDatabaseUrl('postgres://postgres:postgres@localhost:54329/inbound_dev')).toThrow();
    expect(() => assertTestDatabaseUrl('postgres://postgres:postgres@localhost:54329/inbound_test_backup')).toThrow();
    expect(() => assertTestDatabaseUrl('postgres://u:p@db.example.com:5432/inbound_test')).toThrow();
    expect(() => assertTestDatabaseUrl('not a url')).toThrow();
  });

  it('throws for a scheme other than postgres: and postgresql: (pg reads socket:// as a socket folder)', () => {
    expect(() => assertTestDatabaseUrl('socket://localhost/x_test')).toThrow();
    expect(() => assertTestDatabaseUrl('http://localhost:5432/x_test')).toThrow();
  });

  it('throws when the URL has a query string (pg takes ?host= over the host in the URL)', () => {
    expect(() => assertTestDatabaseUrl('postgres://u:p@localhost:5432/x_test?host=db.example.com')).toThrow();
    expect(() => assertTestDatabaseUrl('postgres://u:p@localhost:5432/x_test?sslmode=disable')).toThrow();
  });

  it('keeps the address out of the error, also when the URL does not parse', () => {
    for (const url of ['postgres://u:s3cret-pw@db.example.com:5432/inbound_dev', 'postgres://u:s3cret-pw@bad host/x_test']) {
      let caught: unknown = null;
      try {
        assertTestDatabaseUrl(url);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain('s3cret-pw');
      expect((caught as Error).cause).toBeUndefined();
    }
  });
});
