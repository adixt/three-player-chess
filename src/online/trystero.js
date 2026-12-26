export async function connectTrystero(code, relay = 'auto') {
  let strategy;
  let activeRelay;
  if (relay === 'mqtt') {
    strategy = await import('@trystero-p2p/mqtt');
    activeRelay = 'mqtt';
  } else if (relay === 'nostr') {
    strategy = await import('@trystero-p2p/nostr');
    activeRelay = 'nostr';
  } else {
    try {
      strategy = await import('@trystero-p2p/nostr');
      activeRelay = 'nostr';
    } catch {
      strategy = await import('@trystero-p2p/mqtt');
      activeRelay = 'mqtt';
    }
  }

  const room = strategy.joinRoom({ appId: 'szachy-3-osobowe-yalta-v1' }, code);
  try {
    const { peerId: selfId } = await room.getSelf();
    return {
      selfId,
      relay: activeRelay,
      onPeerJoin: (callback) => room.onPeerJoin(({ peerId }) => callback(peerId), { replay: true }),
      onPeerLeave: (callback) => room.onPeerLeave(({ peerId }) => callback(peerId)),
      listen(actionName, callback) {
        const action = room.makeAction(actionName);
        action.onMessage((data, { peerId }) => callback(data, peerId));
        return (data, target) => action.send(data, target ? { target } : undefined);
      },
      close: () => room.leave(),
    };
  } catch (error) {
    await room.leave();
    throw error;
  }
}
