//@ts-check

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@day-r/dto'],
  ...(process.env.NODE_ENV === 'development' && {
    pageExtensions: ['dev.tsx', 'tsx', 'ts', 'jsx', 'js'],
  }),
};

module.exports = nextConfig;
