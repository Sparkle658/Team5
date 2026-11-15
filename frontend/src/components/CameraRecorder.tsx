import GuidedCaptureRecorder from './GuidedCaptureRecorder';
import type { DeviceCapture } from '../lib/device-level';
import type { MovementId, Side } from '../lib/types';

export type RecordingTimes = {
  startedAt: string; endedAt: string; device?: DeviceCapture;
  side_view_confirmed?: boolean; external_rotation_setup_confirmed?: boolean;
};
type Props = {
  visible: boolean; movementId?: MovementId; side?: Side;
  onClose: () => void;
  onRecorded: (uri: string, interrupted?: boolean, times?: RecordingTimes) => void;
};

export default function CameraRecorder({ visible, ...props }: Props) {
  return visible ? <GuidedCaptureRecorder {...props} /> : null;
}
