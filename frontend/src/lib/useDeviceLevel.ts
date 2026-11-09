import { useEffect, useRef, useState } from 'react';
import { DeviceMotion } from 'expo-sensors';
import { summarizeRoll, tiltFromGravity, type DeviceCapture, type Tilt } from './device-level';

const MOTION_INTERVAL_MS = 100;

/**
 * Live phone tilt while the camera is shown. Roll samples are kept only between
 * startSampling() and stopSampling(), i.e. while a video is being written.
 */
export function useDeviceLevel(enabled: boolean) {
  const [tilt, setTilt] = useState<Tilt | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const sampling = useRef(false);
  const samples = useRef<number[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let subscription: { remove: () => void } | null = null;
    let stopped = false;
    void DeviceMotion.isAvailableAsync().then(available => {
      if (stopped) return;
      if (!available) { setUnavailable(true); return; }
      DeviceMotion.setUpdateInterval(MOTION_INTERVAL_MS);
      subscription = DeviceMotion.addListener(({ accelerationIncludingGravity }) => {
        const next = accelerationIncludingGravity ? tiltFromGravity(accelerationIncludingGravity) : null;
        setTilt(next);
        if (next && sampling.current) samples.current.push(next.roll);
      });
    }).catch(() => { if (!stopped) setUnavailable(true); });
    return () => { stopped = true; subscription?.remove(); setTilt(null); };
  }, [enabled]);

  const startSampling = () => { samples.current = []; sampling.current = true; };
  const stopSampling = (): DeviceCapture => { sampling.current = false; return summarizeRoll(samples.current); };
  return { tilt, unavailable, startSampling, stopSampling };
}
