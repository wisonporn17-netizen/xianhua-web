/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'pub-8fca2b7c08c44b409a2ad87721377e05.r2.dev',
      },
      {
        protocol: 'https',
        hostname: '**.r2.dev',
      },
      {
        protocol: 'https',
        hostname: '**.r2.cloudflarestorage.com',
      },
    ],
  },
  // หน้านิยายเสียงเดิมถูกเอาออกจากเว็บ: พาไปหน้าซีรีส์แทน
  async redirects() {
    return [
      { source: '/novels', destination: '/series', permanent: false },
      { source: '/novels/:path*', destination: '/series', permanent: false },
      { source: '/categories', destination: '/series', permanent: false },
      { source: '/top', destination: '/series', permanent: false },
      { source: '/latest', destination: '/series', permanent: false },
    ];
  },
};

module.exports = nextConfig;
