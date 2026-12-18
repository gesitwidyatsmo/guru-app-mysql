import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  // SW hanya aktif di production — ini BENAR sesuai standar PWA.
  // Untuk test PWA: jalankan `npm run build && npm run start`
  disable: process.env.NODE_ENV === "development",
  fallbacks: {
    document: "/offline",
  },
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: false,
  // Jangan reload paksa saat online kembali — bisa memicu redirect ke login di standalone mode
  reloadOnOnline: false,
  workboxOptions: {
    runtimeCaching: [
      {
        // Navigasi halaman (GET): NetworkFirst agar selalu fresh, fallback ke cache
        urlPattern: /^\/(?!api\/).*/i,
        handler: 'NetworkFirst',
        method: 'GET',
        options: {
          cacheName: 'pages-cache',
          networkTimeoutSeconds: 10,
          expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 }, // 1 Hari
        },
      },
      {
        // Cloudflare R2 Storage (Gambar / Lampiran): StaleWhileRevalidate untuk load cepat aset media
        urlPattern: /^https:\/\/.*\.(?:r2\.dev|r2\.cloudflarestorage\.com)\/.*/i,
        handler: 'StaleWhileRevalidate',
        method: 'GET',
        options: {
          cacheName: 'r2-storage',
          expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }, // 7 Hari
        },
      },
      {
        // Semua Internal API (/api/*): NetworkOnly agar data CRUD selalu real-time dari server & tidak pernah tertimpa cache SW
        urlPattern: /\/api\/.*/i,
        handler: 'NetworkOnly',
        method: 'GET',
      },
      {
        // Aset statis (GET saja): CacheFirst karena tidak berubah antar deploy
        urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|ico|woff2?)$/i,
        handler: 'CacheFirst',
        method: 'GET',
        options: {
          cacheName: 'static-assets',
          expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 }, // 30 Hari
        },
      },
    ],
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
	compiler: {
		styledComponents: true,
	},
	// CATATAN: `turbopack: {}` DIHAPUS — Turbopack tidak mendukung webpack plugins,
	// dan @ducanh2912/next-pwa bekerja via Workbox (webpack plugin).
	// Turbopack tetap aktif di `npm run dev` via CLI flag, ini tidak berpengaruh ke production build.
	devIndicators: {
		appIsrStatus: false,
		buildActivity: false,
	},
};

export default withPWA(nextConfig);
