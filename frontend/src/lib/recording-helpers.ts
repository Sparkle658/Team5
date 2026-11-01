export type PreviewFrame = { x: number; y: number; width: number; height: number };

/** The drawable video region, excluding letterbox bars and external controls. */
export function containFrame(
  containerWidth: number,
  containerHeight: number,
  sourceWidth: number,
  sourceHeight: number,
): PreviewFrame {
  const dimensions = [containerWidth, containerHeight, sourceWidth, sourceHeight];
  if (dimensions.some(value => !Number.isFinite(value) || value <= 0)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scale = Math.min(containerWidth / sourceWidth, containerHeight / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    x: (containerWidth - width) / 2,
    y: (containerHeight - height) / 2,
    width,
    height,
  };
}

/** A response-loss retry must use the original body and request ID. */
export function snapshotSubmission<T>(candidate: T, pending: T | null): T {
  return pending ?? JSON.parse(JSON.stringify(candidate)) as T;
}

/** Validation rejection is definitive; network/5xx/409 failures are ambiguous. */
export function canEditRejectedSubmission(status: number): boolean {
  return status === 400 || status === 422;
}

/** Serialize storage writes and let a later write recover after one failure. */
export function createWriteQueue() {
  let tail: Promise<void> = Promise.resolve();
  return (write: () => Promise<void>): Promise<void> => {
    const operation = tail.catch(() => {}).then(write);
    tail = operation;
    return operation;
  };
}

/** Publish a fresh draft only after its durable replacement succeeds. */
export async function commitAfterWrite<T>(
  next: T,
  write: (value: T) => Promise<void>,
  commit: (value: T) => void,
): Promise<void> {
  await write(next);
  commit(next);
}
