process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://elms:elms_dev_password@127.0.0.1:55432/elms_dev?schema=public';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-change-me-at-least-32-chars';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-change-me-at-least-32-chars';
process.env.COOKIE_SECRET ??= 'test-cookie-secret-change-me-at-least-32-chars';
process.env.ENCRYPTION_KEY ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
