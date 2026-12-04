export const assertTestDatabaseUrl = (value) => {
  let url;
  try { url = new URL(value); } catch { throw new Error('TEST_DATABASE_URL must be a PostgreSQL URL.'); }
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !decodeURIComponent(url.pathname).endsWith('_test')) {
    throw new Error('Refusing test database access: the database name must end in _test.');
  }
  return value;
};

export const getTestDatabaseUrl = () => assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/taskflow_test?schema=public'
);
