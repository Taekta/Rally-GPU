import { defineConfig } from 'vite';

export default defineConfig({
  // allowedHosts: any Tailscale https name, so the phone gets a secure link (needed for WebGPU)
  server: { host: '0.0.0.0', port: 5310, strictPort: true, allowedHosts: ['.ts.net'] },
  preview: { host: '0.0.0.0', port: 5311, strictPort: true },
  build: { target: 'esnext' },              // top-level await (WebGPU start-up)
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
});
