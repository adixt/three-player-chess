// Relay signaling frames between browsers without opening public WebSockets.
export async function routeNostrRelay(context) {
  const sockets = new Map();
  const events = new Map();

  function matches(event, filter) {
    const topics = event.tags.filter(([key]) => key === 'x').map(([, topic]) => topic);
    return filter.kinds.includes(event.kind) && event.created_at >= filter.since
      && topics.some((topic) => filter['#x'].includes(topic));
  }

  await context.routeWebSocket(/^wss:\/\//, (socket) => {
    const subscriptions = new Map();
    sockets.set(socket, subscriptions);
    const send = (frame) => socket.send(JSON.stringify(frame));
    socket.onClose(() => sockets.delete(socket));
    socket.onMessage((frame) => {
      const [type, id, ...filters] = JSON.parse(frame);
      if (type === 'REQ') {
        subscriptions.set(id, filters);
        for (const event of events.values()) {
          if (filters.some((filter) => matches(event, filter))) send(['EVENT', id, event]);
        }
        send(['EOSE', id]);
      } else if (type === 'CLOSE') {
        subscriptions.delete(id);
      } else if (type === 'EVENT') {
        const event = id;
        send(['OK', event.id, true, '']);
        if (events.has(event.id)) return;
        events.set(event.id, event);
        for (const [peer, peerSubscriptions] of sockets) {
          for (const [subId, peerFilters] of peerSubscriptions) {
            if (peerFilters.some((filter) => matches(event, filter))) {
              peer.send(JSON.stringify(['EVENT', subId, event]));
            }
          }
        }
      }
    });
  });
}
