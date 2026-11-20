import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['PORT', 'VITE_API_TARGET']);
  return {
    root: 'frontend',
    envDir: process.cwd(),
    build: { outDir: '../dist', emptyOutDir: true },
    server: {
      proxy: {
        '/api': {
          target: env.VITE_API_TARGET || `http://127.0.0.1:${env.PORT || 3000}`,
        },
      },
    },
  };
});
