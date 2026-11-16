export const VIDEO_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

type UploadFile = { uri: string; name: string; mimeType: string; requestId: string };
export type VideoUploadResponse = { status: number; body: string };
type FailureKind = 'timeout' | 'network' | 'cancelled';

export class VideoUploadError extends Error {
  readonly kind: FailureKind;
  readonly uploadComplete: boolean;

  constructor(kind: FailureKind, uploadComplete: boolean) {
    const message = kind === 'cancelled'
      ? '영상 업로드가 중단됐어요. 저장된 영상으로 다시 시도할 수 있어요.'
      : kind === 'timeout'
        ? uploadComplete
          ? '영상 전송은 끝났지만 서버의 영상 확인 응답을 기다리다 시간이 초과됐어요. 저장된 영상으로 다시 시도해 주세요.'
          : '영상 업로드 시간이 초과됐어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'
        : uploadComplete
          ? '영상 전송 후 서버 연결이 끊겼어요. 저장된 영상으로 다시 시도해 주세요.'
          : '영상을 전송하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
    super(message);
    this.name = kind === 'timeout' ? 'TimeoutError' : kind === 'cancelled' ? 'AbortError' : 'NetworkError';
    this.kind = kind;
    this.uploadComplete = uploadComplete;
  }
}

type UploadOptions = {
  url: string;
  file: UploadFile;
  token: string;
  signal: AbortSignal;
  onProgress?: (percent: number) => void;
  timeoutMs?: number;
};
type Dependencies = { createRequest: () => XMLHttpRequest; createFormData: () => FormData };
// React Native's multipart implementation also accepts local file URI parts.
// Keep that extension local because the project's DOM FormData type omits it.
type NativeUploadBody = FormData & {
  append(name: string, value: { uri: string; name: string; type: string }): void;
};

/** Android RN networking honors XHR.timeout as a total call timeout, without the
 * legacy FileSystem client's separate 60-second read/write limits. The caller
 * owns URL validation, auth leases and HTTP status/JSON interpretation. */
export function uploadVideoTransport(options: UploadOptions, dependencies: Dependencies = {
  createRequest: () => new XMLHttpRequest(),
  createFormData: () => new FormData(),
}): Promise<VideoUploadResponse> {
  const { url, file, token, signal, onProgress } = options;
  const timeoutMs = options.timeoutMs ?? VIDEO_UPLOAD_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let uploadComplete = false;
    const cancellation = () => signal.reason instanceof Error ? signal.reason : new VideoUploadError('cancelled', uploadComplete);
    if (signal.aborted) { reject(cancellation()); return; }
    const xhr = dependencies.createRequest();
    let settled = false;
    let lastProgress = -1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      xhr.onload = xhr.onerror = xhr.ontimeout = xhr.onabort = null;
      xhr.upload.onprogress = xhr.upload.onload = null;
    };
    const finish = (error: unknown, response?: VideoUploadResponse) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (response) resolve(response); else reject(error);
    };
    const stop = (error: unknown) => {
      if (settled) return;
      // Settle and detach first: a synchronous native onabort must not replace
      // the timeout or account-switch reason that caused cancellation.
      finish(error);
      try { xhr.abort(); } catch { /* The request is already rejected. */ }
    };
    const cancel = () => stop(cancellation());
    const reportProgress = (percent: number) => {
      if (settled || percent === lastProgress) return;
      lastProgress = percent;
      try { onProgress?.(percent); } catch (error) { stop(error); }
    };
    xhr.upload.onprogress = event => {
      if (settled || !event.lengthComputable || !Number.isFinite(event.loaded) || !Number.isFinite(event.total) || event.total <= 0 || event.loaded < 0) return;
      uploadComplete ||= event.loaded >= event.total;
      // Keep 100% for a finished request body, not rounding of the last bytes.
      reportProgress(uploadComplete ? 100 : Math.min(99, Math.round(100 * event.loaded / event.total)));
    };
    xhr.upload.onload = () => {
      if (settled) return;
      uploadComplete = true;
      reportProgress(100);
    };
    xhr.onload = () => {
      if (settled) return;
      if (signal.aborted) { cancel(); return; }
      if (xhr.status === 0) { finish(new VideoUploadError('network', uploadComplete)); return; }
      finish(undefined, { status: xhr.status, body: xhr.responseText });
    };
    xhr.onerror = () => finish(new VideoUploadError('network', uploadComplete));
    xhr.ontimeout = () => stop(new VideoUploadError('timeout', uploadComplete));
    xhr.onabort = () => finish(cancellation());
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) { cancel(); return; }
    try {
      const body = dependencies.createFormData() as NativeUploadBody;
      body.append('request_id', file.requestId);
      body.append('original_filename', file.name);
      // React Native streams a local URI multipart part; do not read the video
      // into JavaScript or supply a Content-Type without the native boundary.
      body.append('file', { uri: file.uri, name: file.name, type: file.mimeType });
      xhr.open('POST', url, true);
      xhr.timeout = timeoutMs;
      xhr.withCredentials = false;
      xhr.responseType = 'text';
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      if (settled || signal.aborted) { cancel(); return; }
      // Also bound wall time if a platform cannot deliver its timeout event.
      timer = setTimeout(() => stop(new VideoUploadError('timeout', uploadComplete)), timeoutMs);
      xhr.send(body);
    } catch (error) { stop(error); }
  });
}
