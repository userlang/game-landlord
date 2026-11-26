import { defineConfig } from 'vite';

// 真实 Java 后端地址：默认 8085（8080 常被别的服务占用），可用环境变量覆盖
//   LANDLORD_WS=http://127.0.0.1:8080 npm run dev
const BACKEND = process.env.LANDLORD_WS ?? 'http://127.0.0.1:8085';

export default defineConfig({
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      // 前端默认连同源 ws://<host>/ratel，由 vite 转发到真实后端
      '/ratel': { target: BACKEND, ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
