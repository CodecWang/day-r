// The first frame on every connection reports Redis availability and triggers
// an HTTP snapshot, covering changes that occurred while disconnected.
export function watchTasks(setConnected: (online: boolean) => void, refresh: () => boolean) {
  if (typeof EventSource === 'undefined') return;
  const stream = new EventSource('/api/v1/photos/tasks/events');
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    // A terminal update may have arrived during an older HTTP snapshot.
    timer = refresh() ? undefined : setTimeout(flush, 300);
  }
  stream.onmessage = ({ data }) => {
    setConnected(data === 'changed');
    timer ??= setTimeout(flush, 300);
  };
  stream.onerror = () => setConnected(false);
  return () => {
    clearTimeout(timer);
    stream.close();
  };
}
