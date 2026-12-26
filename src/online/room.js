export function normalizeRoomCode(code) {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'SZACHY-';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export function createRoomSession({ connect, getNick, events }) {
  let room = null;
  let connecting = false;
  let code = '';
  let selfId = '';
  let hostId = '';
  let actions = {};
  let connectionId = 0;
  const peers = new Map();

  function isHost() {
    return !room || hostId === selfId;
  }

  function status() {
    return { online: !!room, connecting, code, selfId, hostId, peerCount: peers.size + 1 };
  }

  function recomputeHost() {
    const previousHost = hostId;
    hostId = [selfId, ...peers.keys()].sort()[0];
    if (previousHost && previousHost !== hostId && isHost()) events.onHostChanged();
  }

  function send(action, data, target) {
    actions[action]?.(data, target).catch((error) => {
      console.warn('Nie udało się wysłać wiadomości P2P.', error);
    });
  }

  function close(connection) {
    connection?.close().catch((error) => {
      console.warn('Nie udało się zamknąć połączenia P2P.', error);
    });
  }

  function leave(notify = true) {
    connectionId++;
    const previousRoom = room;
    room = null;
    connecting = false;
    code = '';
    selfId = '';
    hostId = '';
    peers.clear();
    actions = {};
    close(previousRoom);
    events.onLeave(notify);
  }

  async function join(rawCode) {
    const normalized = normalizeRoomCode(rawCode);
    if (!normalized) {
      events.onInvalidCode();
      return;
    }

    leave(false);
    const attempt = connectionId;
    code = normalized;
    connecting = true;
    events.onConnecting();

    try {
      const activeRoom = await connect(code);
      if (attempt !== connectionId) {
        close(activeRoom);
        return;
      }

      room = activeRoom;
      connecting = false;
      selfId = activeRoom.selfId;
      hostId = selfId;

      const receivers = {
        hello(data, peerId) {
          const nick = data.nick || 'Gracz';
          peers.set(peerId, nick);
          events.onHello(peerId, nick);
        },
        sync: events.onSync,
        move: events.onMove,
        seat: events.onSeat,
        chat: events.onChat,
        resign: (data, peerId) => events.onResign?.(data, peerId),
        draw: (data, peerId) => events.onDraw?.(data, peerId),
      };
      for (const [action, receiver] of Object.entries(receivers)) {
        actions[action] = activeRoom.listen(action, (data, peerId) => {
          if (room === activeRoom) receiver(data, peerId);
        });
      }

      events.onJoin(code);
      room.onPeerJoin((peerId) => {
        if (room !== activeRoom) return;
        peers.set(peerId, 'Gracz');
        recomputeHost();
        send('hello', { nick: getNick() }, peerId);
        events.onPeerJoin(peerId);
      });
      room.onPeerLeave((peerId) => {
        if (room !== activeRoom) return;
        const nick = peers.get(peerId) || 'Gracz';
        peers.delete(peerId);
        events.onPeerDeparted(peerId);
        recomputeHost();
        events.onPeerLeave(nick);
      });
    } catch (error) {
      if (attempt !== connectionId) return;
      const previousRoom = room;
      room = null;
      close(previousRoom);
      actions = {};
      connecting = false;
      events.onError(error);
    }
  }

  return { isHost, status, send, join, leave };
}
