import type { NextConfig } from 'next';

// The Drogon trails API, as this server reaches it. Browsers call /api/v1/... on this site and
// Next.js forwards them here, so the API itself doesn't have to be reachable from phones.
const API_URL = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:10000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_URL}/api/v1/:path*` }];
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        // the service worker must never be cached, or updates to the app would get stuck
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
    ];
  },

  allowedDevOrigins: ['wendy-ligneous-figurally.ngrok-free.dev'],
};

export default nextConfig;
