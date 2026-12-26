import { PLAYERS } from '../chess/players.js';
import { applySeatAction, humanSeat, localSeats, openSeat, releaseSeats } from '../game/seats.js';
import { createP2PSync } from './p2p-sync.js';
import { createRoomSession } from './room.js';

export const HOST_ROOM_SESSION_KEY = 'chess3_host_room';

function saveHostSession(code) {
  try {
    if (code) globalThis.sessionStorage?.setItem(HOST_ROOM_SESSION_KEY, code);
    else globalThis.sessionStorage?.removeItem(HOST_ROOM_SESSION_KEY);
  } catch {
    // Ignoruj ograniczenia sessionStorage
  }
}

function buildRecoveredSeats(savedSeats, selfId, nick) {
  if (!Array.isArray(savedSeats) || savedSeats.length !== 3) {
    return { seats: [humanSeat(selfId, nick), openSeat(), openSeat()], hostSeatIdx: 0 };
  }
  let hostSeatIdx = savedSeats.findIndex((seat) => seat?.kind === 'human');
  if (hostSeatIdx < 0) hostSeatIdx = 0;
  const seats = savedSeats.map((seat, idx) => {
    if (idx === hostSeatIdx) return humanSeat(selfId, nick);
    if (seat?.kind === 'ai') return { kind: 'ai', peerId: null, nick: 'Bot AI' };
    return openSeat();
  });
  return { seats, hostSeatIdx };
}

export function createGameConnection({ connect, game, board, panel, chat, playTone }) {
  let pendingRecovery = null;

  const room = createRoomSession({
    connect,
    getNick: panel.getNick,
    events: {
      onInvalidCode: () => panel.notice('Podaj kod pokoju.'),
      onConnecting() {
        panel.notice('Łączenie z siecią WebRTC...');
        game.renderStatus();
      },
      onJoin(code) {
        const recovery = pendingRecovery;
        pendingRecovery = null;
        if (recovery) {
          const { seats, hostSeatIdx } = buildRecoveredSeats(recovery.savedSeats, room.status().selfId, panel.getNick());
          game.seats = seats;
          board.rotate(PLAYERS[hostSeatIdx].rotView);
          panel.setRoomLink(code);
          panel.notice(`Przywrócono pokój ${code} jako Host. Wyślij link znajomym!`);
          chat.system(`Przywrócono sesję pokoju ${code}.`);
        } else {
          game.seats = [humanSeat(room.status().selfId, panel.getNick()), openSeat(), openSeat()];
          board.rotate(0);
          panel.setRoomLink(code);
          panel.notice(`Połączono z pokojem ${code}. Wyślij link znajomym!`);
          chat.system(`Dołączyłeś do pokoju ${code}.`);
        }
        if (room.isHost()) saveHostSession(code);
        p2pSync.start();
        game.render();
      },
      onLeave(notify) {
        pendingRecovery = null;
        p2pSync.stop();
        game.seats = localSeats(panel.getNick());
        panel.setRoomLink(null);
        if (notify) {
          saveHostSession(null);
          panel.notice('Wrócono do trybu lokalnego.');
          chat.system('Opuszczono pokój online.');
          game.onLeaveRoom?.();
        }
        game.render();
        game.maybeTriggerBot();
      },
      onError(error) {
        pendingRecovery = null;
        p2pSync.stop();
        panel.notice(`Błąd połączenia P2P: ${error.message || 'brak dostępu do sieci'}`);
        game.renderStatus();
      },
      onHostChanged() {
        saveHostSession(room.status().code);
        chat.system('Przejąłeś rolę Hosta pokoju.');
        broadcast();
        p2pSync.syncClockNow();
        game.maybeTriggerBot();
      },
      onPeerJoin(peerId) {
        broadcast(peerId);
        p2pSync.pingNow();
        p2pSync.syncClockNow();
        chat.system('Nowy gracz dołączył do pokoju.');
        playTone('chat');
        game.renderStatus();
      },
      onPeerDeparted(peerId) {
        releaseSeats(game.seats, peerId);
        game.onSeatChanged?.();
      },
      onPeerLeave(nick) {
        chat.system(`${nick} opuścił pokój.`);
        broadcast();
        game.render();
      },
      onHello(peerId, nick) {
        updateSeatNick(peerId, nick);
        game.renderStatus();
      },
      onSync: game.sync,
      onMove(data, peerId) {
        if (!room.isHost()) return;
        const seat = game.seats[game.turn];
        if (seat.kind !== 'human' || seat.peerId !== peerId) return;
        const move = game.findMove(data.from, data.to);
        if (move) game.executeMove(move, data.promoType || 'Q');
        else broadcast(peerId);
      },
      onSeat(data, peerId) {
        if (room.isHost()) changeSeat(data.seatId, data.action, peerId, data.nick || 'Gracz');
      },
      onChat(data) {
        chat.add(data.author || 'Gracz', data.text || '', false, data.seatId);
        playTone('chat');
      },
      onResign(_data, peerId) {
        if (room.isHost()) game.resignPeer(peerId);
      },
      onDraw(data, peerId) {
        if (room.isHost()) game.handleDrawPeer(peerId, data?.action || 'toggle');
      },
      onTakeback(data, peerId) {
        if (room.isHost()) game.handleTakebackPeer?.(peerId, data?.action || 'toggle');
      },
      onReady(_data, peerId) {
        if (room.isHost()) game.handleReadyPeer?.(peerId);
      },
      onPing(data, peerId) {
        p2pSync.handlePing(data, peerId);
      },
      onPong(data, peerId) {
        p2pSync.handlePong(data, peerId);
      },
      onClock(data, peerId) {
        p2pSync.handleClock(data, peerId);
      },
    },
  });

  const p2pSync = createP2PSync({
    getStatus: room.status,
    isHost: room.isHost,
    send: room.send,
    getClockPayload: () => game.getClockSyncPayload(),
    onClockSync: (payload, halfRtt) => game.applyClockSync(payload, halfRtt),
    onMetricsChange: () => game.renderStatus(),
  });

  function join(code, relay, options = {}) {
    pendingRecovery = options?.restoreHostState ? { savedSeats: options.savedSeats || null } : null;
    return room.join(code, relay);
  }

  function broadcast(targetPeer) {
    if (room.status().online && room.isHost()) room.send('sync', game.serialize(), targetPeer);
  }

  function onMove({ from, to }, promoType, fromLocalUser) {
    if (!room.status().online) return;
    if (room.isHost()) broadcast();
    else if (fromLocalUser) room.send('move', { from, to, promoType });
  }

  function changeSeat(seatId, action, peerId, nick) {
    const { selfId, hostId } = room.status();
    const taken = applySeatAction(game.seats, seatId, action, peerId, nick, hostId);
    if (taken && peerId === selfId) board.rotate(PLAYERS[seatId].rotView);
    game.onSeatChanged?.(seatId);
    broadcast();
    game.render();
    game.maybeTriggerBot();
  }

  function requestSeatChange(seatId, action) {
    const { online, selfId } = room.status();
    if (!online) return;
    const nick = panel.getNick();
    if (room.isHost()) changeSeat(seatId, action, selfId, nick);
    else room.send('seat', { seatId, action, nick });
  }

  function updateSeatNick(peerId, nick) {
    for (const seat of game.seats) {
      if (seat.peerId === peerId) seat.nick = nick;
    }
  }

  function changeNick(nick) {
    const { online, selfId } = room.status();
    if (!online) return;
    room.send('hello', { nick });
    updateSeatNick(selfId, nick);
    broadcast();
    game.renderStatus();
  }

  function sendChat(text) {
    const clean = text.trim();
    if (!clean) return;
    const { online, selfId } = room.status();
    const mySeat = game.seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === selfId);
    const author = panel.getNick();
    const seatId = mySeat >= 0 ? mySeat : null;
    chat.add(author, clean, false, seatId);
    if (online) room.send('chat', { author, text: clean, seatId });
  }

  function requestResign() {
    const { online, selfId } = room.status();
    if (!online) game.resignLocal();
    else if (room.isHost()) game.resignPeer(selfId);
    else room.send('resign', {});
  }

  function requestDraw(action = 'toggle', seatId = null) {
    const { online, selfId } = room.status();
    if (!online) {
      const target = seatId ?? game.getActionableSeat();
      if (target >= 0) game.voteDraw(target, action);
    } else if (room.isHost()) {
      game.handleDrawPeer(selfId, action);
    } else {
      room.send('draw', { action });
    }
  }

  function requestTakeback(action = 'toggle') {
    const { online, selfId } = room.status();
    if (!online) {
      game.undo();
    } else if (room.isHost()) {
      game.handleTakebackPeer?.(selfId, action);
    } else {
      room.send('takeback', { action });
    }
  }

  function requestReady(seatId = null) {
    const { online, selfId } = room.status();
    if (!online) {
      game.toggleReadyLocal?.(seatId);
    } else if (room.isHost()) {
      game.handleReadyPeer?.(selfId);
    } else {
      room.send('ready', {});
    }
  }

  return {
    isHost: room.isHost,
    status: () => ({ ...room.status(), ...p2pSync.getMetrics() }),
    join,
    leave: room.leave,
    broadcast, onMove, requestSeatChange, requestResign, requestDraw, requestTakeback, requestReady, changeNick, sendChat,
  };
}
