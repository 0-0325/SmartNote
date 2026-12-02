import { Capacitor } from "@capacitor/core";
/**
 * 실행 환경 감지.
 * - 서버 모드: `npm run dev` / `npm start` → /api 서버가 Anthropic API 호출
 * - 아티팩트 모드: claude.ai 아티팩트로 열림 → window.claude.use("sample")로 보는 사람의 Claude 계정 사용
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Use = (name: string) => Promise<any>;

export interface SampleFn {
  (input: string, opts?: Record<string, unknown>): Promise<{ text: string; truncated: boolean }>;
  limits(): Promise<{ maxPromptBytes: number; images?: { maxCount: number; maxInputBytes: number; mediaTypes: string[] } }>;
}

export interface DownloadsApi {
  save(req: { filename: string; data: Blob | string | ArrayBuffer }): Promise<{ status: string }>;
}

const claudeUse: Use | null = typeof window !== "undefined" && typeof (window as any).claude?.use === "function" ? (window as any).claude.use.bind((window as any).claude) : null;

/** claude.ai 아티팩트 안에서 실행 중인지 */
export const isArtifact = claudeUse !== null;

/** 설치형 안드로이드 앱(APK) 안에서 실행 중인지 — 서버 없이 기기에서 API 직접 호출 */
export const isNative = !isArtifact && Capacitor.isNativePlatform();

/** 홈 화면에 추가해 쓰는 웹앱 (`npm run build:web`) — 서버 없이 브라우저에서 API 직접 호출 */
export const isWebApp = !isArtifact && !isNative && import.meta.env.MODE === "web";

/** 기기에서 Anthropic API를 직접 호출 (키는 이 기기에만 저장) */
export const useDirectApi = isNative || isWebApp;

/** 강의자료를 기기에서 읽어 쓰는 모드 (서버 Files API 대신) */
export const localMaterials = isArtifact || useDirectApi;

let samplePromise: Promise<SampleFn | null> | null = null;
export function getSample(): Promise<SampleFn | null> {
  if (!claudeUse) return Promise.resolve(null);
  samplePromise ??= claudeUse("sample").catch(() => null);
  return samplePromise;
}

let downloadsPromise: Promise<DownloadsApi | null> | null = null;
export function getDownloads(): Promise<DownloadsApi | null> {
  if (!claudeUse) return Promise.resolve(null);
  downloadsPromise ??= claudeUse("downloads").catch(() => null);
  return downloadsPromise;
}

/** sample 오류 코드 → 사용자 안내 문구 */
export function sampleErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code;
  switch (code) {
    case "not_granted":
      return "사용을 허용하지 않아 풀이·텍스트 변환을 쓸 수 없습니다. 페이지를 새로 열면 다시 허용할 수 있어요.";
    case "sampling_disabled":
      return "이 계정에서는 풀이·텍스트 변환 사용이 꺼져 있습니다.";
    case "rate_limited":
      return (e as { reason?: string }).reason === "usage_limit"
        ? "사용 한도에 도달했습니다. 잠시 후 다시 시도하세요."
        : "요청이 너무 잦습니다. 잠시 후 다시 시도하세요.";
    case "session_expired":
      return "claude.ai 로그인이 만료되었습니다. 다시 로그인하세요.";
    case "images_unavailable":
      return "이 화면에서는 영역 이미지를 보낼 수 없습니다.";
    case "image_rejected":
      return "영역 이미지를 처리할 수 없습니다. 영역을 조금 작게 다시 지정해 보세요.";
    case "refused":
      return "이 영역은 풀 수 없습니다. 영역을 다시 지정해 보세요.";
    case "prompt_too_large":
      return "강의자료가 너무 깁니다. 참조할 자료 수를 줄여 주세요.";
    case "empty_completion":
      return "답을 만들지 못했습니다. 영역을 다시 지정해 보세요.";
    case "cancelled":
      return "취소되었습니다.";
    default:
      return "연결에 문제가 생겼습니다. 다시 시도하세요.";
  }
}
