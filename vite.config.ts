import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * `npm run build:web` (mode "web"): iPad 홈 화면에 추가해 쓰는 웹앱.
 * - 홈 화면 아이콘·전체 화면 설정
 * - 콘텐츠 보안 정책: 이 앱 자신과 Anthropic API, 글꼴 외에는 어디로도 연결하지 못하게 막음
 *   (노트·API 키가 다른 곳으로 새어 나갈 길을 브라우저 수준에서 차단)
 */
function webAppHead(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://api.anthropic.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "smartnote-web-app-head",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<title>SmartNote</title>",
        `<title>SmartNote</title>
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="referrer" content="no-referrer" />
    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="apple-touch-icon" href="./icon-180.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="SmartNote" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />`,
      );
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), ...(mode === "web" ? [webAppHead()] : [])],
  build: mode === "web" ? { outDir: "dist-web" } : undefined,
  server: { port: 5173, proxy: { "/api": "http://localhost:8787" } },
}));
