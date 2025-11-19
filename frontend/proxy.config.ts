import type { ProxyOptions } from 'vite';

/**
 * 开发环境代理配置
 * 将前端开发服务器的 API 请求代理到后端服务器
 */
export const proxyConfig: Record<string, string | ProxyOptions> = {
    // 代理所有 /api 请求到后端 PocketBase 服务器
    '/api': {
        target: 'http://localhost:8090',
        changeOrigin: true,
        secure: false,
        ws: true,
        // 开启日志以便调试
        configure: (proxy, _options) => {
            proxy.on('error', (err, _req, _res) => {
                console.log('proxy error', err);
            });
            proxy.on('proxyReq', (proxyReq, req, _res) => {
                console.log('Sending Request:', req.method, req.url, '=>', proxyReq.path);
            });
            proxy.on('proxyRes', (proxyRes, req, _res) => {
                console.log('Received Response:', proxyRes.statusCode, req.url);
            });
        },
    },
};

export default proxyConfig;

