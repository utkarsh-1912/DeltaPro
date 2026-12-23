import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // This folder is the project root even when a parent folder has its own lockfile.
  turbopack: { root: __dirname },
  serverExternalPackages: ['@prisma/client', 'prisma'],
  // No other site may frame DeltaPro: the consent and confirmation screens must not be clickjacked.
  headers: async () => [...['/oauth/authorize', '/confirm/:id'].map(source => ({
    // These addresses carry one-time details, so no other site learns them.
    source, headers: [{ key: 'Referrer-Policy', value: 'same-origin' }],
  })), {
    source: '/((?!oauth/authorize|confirm/).*)',
    headers: [{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }],
  }, {
    source: '/:path*',
    headers: [
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
    ],
  }],
};

export default nextConfig;
