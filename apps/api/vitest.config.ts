import { defineConfig } from 'vitest/config';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://erp:erp@localhost:5432/school_erp_test';

export default defineConfig({
  test: {
    globalSetup: './test/global-setup.ts',
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB,
      JWT_SECRET: 'test-secret-0123456789abcdef',
      JWT_REFRESH_SECRET: 'test-refresh-0123456789abcdef',
      OTP_DEV_ECHO: 'true',
      UPLOAD_DIR: './.test-uploads',
    },
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});
