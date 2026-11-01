import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

type PollTask = (canApply: () => boolean) => Promise<void>;

/** Poll only while this screen is focused and the native app is active. */
export function useForegroundPolling(task: PollTask, intervalMs: number, enabled = true, queryKey = '') {
  const taskRef = useRef(task);
  taskRef.current = task;

  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let disposed = false;
    let running = false;
    let generation = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const poll = async () => {
      if (disposed || running || AppState.currentState !== 'active') return;
      running = true;
      const requestGeneration = generation;
      const canApply = () => !disposed
        && requestGeneration === generation
        && AppState.currentState === 'active';
      try {
        await taskRef.current(canApply);
      } finally {
        running = false;
      }
    };

    const resume = () => {
      if (timer) clearInterval(timer);
      if (AppState.currentState !== 'active') return;
      void poll();
      timer = setInterval(() => void poll(), intervalMs);
    };

    const subscription = AppState.addEventListener('change', state => {
      generation += 1;
      if (timer) clearInterval(timer);
      timer = undefined;
      if (state === 'active') resume();
    });

    resume();
    return () => {
      disposed = true;
      generation += 1;
      if (timer) clearInterval(timer);
      subscription.remove();
    };
  }, [enabled, intervalMs, queryKey]));
}
