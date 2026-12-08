// Both the provider and the browser use UTF-8 server-sent events.
export async function* eventData(body) {
  const maxEventSize = 65_536;
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let pending = '';
  let eventLines = [];
  let eventSize = 0;
  let ended = false;
  try {
    while (!ended) {
      const { value, done } = await reader.read();
      ended = done;
      pending += decoder.decode(value, { stream: !done });
      // A CR at the end of a read can still be followed by LF in the next read.
      const trailingCR = !done && pending.endsWith('\r');
      const lines = (trailingCR ? pending.slice(0, -1) : pending).split(/\r\n|\r|\n/);
      pending = lines.pop() + (trailingCR ? '\r' : '');
      for (const line of lines) {
        if (line.length > maxEventSize) throw new Error('Некорректный поток.');
        if (line.startsWith('data:')) {
          const field = line.slice(line[5] === ' ' ? 6 : 5);
          eventSize += field.length + Number(eventLines.length > 0);
          if (eventSize > maxEventSize) throw new Error('Некорректный поток.');
          eventLines.push(field);
        }
        if (!line && eventLines.length) {
          const data = eventLines.join('\n');
          eventLines = [];
          eventSize = 0;
          yield data;
        }
      }
      if (pending.length > maxEventSize) throw new Error('Некорректный поток.');
    }
  } finally {
    if (!ended) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
