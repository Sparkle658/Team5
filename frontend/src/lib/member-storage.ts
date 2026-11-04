import { createWriteQueue } from './recording-helpers';

// Preserve write ordering when the same member leaves and reopens a screen.
const queues = new Map<string, ReturnType<typeof createWriteQueue>>();
export function memberWriteQueue(key: string) {
  let queue = queues.get(key);
  if (!queue) { queue = createWriteQueue(); queues.set(key, queue); }
  return queue;
}
