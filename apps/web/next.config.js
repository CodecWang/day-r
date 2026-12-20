//@ts-check

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@day-r/dto'],
  experimental: {
    turbopackChunking: { minChunkSize: 7000 },
  },
  ...(process.env.NODE_ENV === 'development' && {
    pageExtensions: ['dev.tsx', 'tsx', 'ts', 'jsx', 'js'],
  }),
};

if (process.env.DAYR_STANDALONE === '1') {
  nextConfig.output = 'standalone';
  nextConfig.outputFileTracingRoot = require('node:path').resolve(__dirname, '../..');
}

module.exports = nextConfig;
