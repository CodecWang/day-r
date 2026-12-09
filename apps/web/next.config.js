//@ts-check

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@day-r/dto'],
  async rewrites() {
    const origin = process.env.API_ORIGIN || 'http://127.0.0.1:3001';
    return [{ source: '/api/v1/:path*', destination: `${origin}/api/v1/:path*` }];
  },
};

module.exports = nextConfig;
