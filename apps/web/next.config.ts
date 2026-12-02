import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@erp/shared'],
  reactStrictMode: true,
};

export default config;
