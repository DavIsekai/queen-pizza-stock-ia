import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (!res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(
                JSON.stringify({
                  error: {
                    code: 'LOCAL_API_UNREACHABLE',
                    message:
                      'El servidor Python local (/api) no está activo en 127.0.0.1:8000. Ejecuta "npm run api:dev" en una segunda terminal.',
                    details: {},
                  },
                })
              );
            }
          });
        },
      },
    },
  },
  build: {
    outDir: 'dist',
  },
});
