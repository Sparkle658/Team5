import type { Setup } from './types';
import { newAnalysisSetup } from './analysis-setup.ts';

export const COMFORT_CAPTURE_PROTOCOL = 'upper-body-side-comfort-v1' as const;
export const RAISED_CAPTURE_PROTOCOL = 'upper-body-side-raised-v1' as const;

/** A protocol describes how this file was made, not today's selected settings. */
export function withoutCaptureProtocol(setup: Setup): Setup {
  const { capture_protocol: _protocol, ...rest } = setup;
  return rest;
}

// Measured while the file was recorded (sensor and camera checklist), so a reanalysis keeps them.
const RECORDING_FIELDS = ['tripod_used', 'level_confirmed', 'side_view_confirmed', 'device_roll_deg', 'device_roll_range_deg', 'camera_facing', 'video_mirrored', 'external_rotation_setup_confirmed'] as const;

/** A picked file has no sensor data or in-app checklist. */
export function setupForLibrary(setup: Setup): Setup {
  const { device_roll_deg: _roll, device_roll_range_deg: _range, camera_facing: _camera, video_mirrored: _mirror, external_rotation_setup_confirmed: _confirmed, ...rest } = withoutCaptureProtocol(setup);
  return { ...newAnalysisSetup(rest), tripod_used: false, level_confirmed: false, side_view_confirmed: false };
}

export function setupForCamera(setup: Setup): Setup {
  const legacy = newAnalysisSetup(withoutCaptureProtocol(setup));
  if (setup.movement_id === 'shoulder_external_rotation') return { ...legacy, reference_mode: 'none', camera_facing: 'back', video_mirrored: false, external_rotation_setup_confirmed: false };
  // A previous external-rotation preparation must not label another movement's file.
  delete legacy.camera_facing;
  delete legacy.video_mirrored;
  delete legacy.external_rotation_setup_confirmed;
  return (setup.movement_id ?? 'shoulder_flexion') === 'shoulder_flexion'
    ? { ...legacy, capture_protocol: COMFORT_CAPTURE_PROTOCOL } : legacy;
}

export function setupForReanalysis(settings: Setup, original: Setup): Setup {
  const clean = newAnalysisSetup(withoutCaptureProtocol(settings));
  for (const field of RECORDING_FIELDS) {
    if (original[field] === undefined) delete clean[field as 'device_roll_deg'];
    else Object.assign(clean, { [field]: original[field] });
  }
  return original.capture_protocol ? { ...clean, capture_protocol: original.capture_protocol } : clean;
}

export function baselineLabel(protocol?: string | null): string {
  if (protocol === 'upper-body-front-external-rotation-v1') return '외회전 시작 자세';
  if (protocol === COMFORT_CAPTURE_PROTOCOL) return '편안한 시작 자세';
  return protocol === RAISED_CAPTURE_PROTOCOL ? '팔을 올린 시작 자세' : '팔을 내린 시작 자세';
}
