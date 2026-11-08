import type { Setup } from './types';

export const COMFORT_CAPTURE_PROTOCOL = 'upper-body-side-comfort-v1' as const;
export const RAISED_CAPTURE_PROTOCOL = 'upper-body-side-raised-v1' as const;

/** A protocol describes how this file was made, not today's selected settings. */
export function withoutCaptureProtocol(setup: Setup): Setup {
  const { capture_protocol: _protocol, ...rest } = setup;
  return rest;
}

export function setupForCamera(setup: Setup): Setup {
  const legacy = withoutCaptureProtocol(setup);
  return (setup.movement_id ?? 'shoulder_flexion') === 'shoulder_flexion'
    ? { ...legacy, capture_protocol: COMFORT_CAPTURE_PROTOCOL } : legacy;
}

export function setupForReanalysis(settings: Setup, original: Setup): Setup {
  const clean = withoutCaptureProtocol(settings);
  return original.capture_protocol ? { ...clean, capture_protocol: original.capture_protocol } : clean;
}

export function baselineLabel(protocol?: string | null): string {
  if (protocol === COMFORT_CAPTURE_PROTOCOL) return '편안한 시작 자세';
  return protocol === RAISED_CAPTURE_PROTOCOL ? '팔을 올린 시작 자세' : '팔을 내린 시작 자세';
}
