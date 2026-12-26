import { generateRoomCode } from '../online/room.js';

export function createRoomPanel({
  nickInput, roomCodeInput, createRoomBtn, joinRoomBtn, copyLinkBtn, leaveRoomBtn,
  p2pNotice, netPill, roomRoleTag, peerCountLabel, activeRoomCode, p2pDisconnected, p2pConnected,
  onJoin, onLeave, onNickChange,
}) {
  function getNick() {
    return nickInput.value.trim() || 'Gracz';
  }

  function notice(text) {
    p2pNotice.textContent = text;
  }

  function setRoomLink(code) {
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code);
      else url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Gra działa również wtedy, gdy przeglądarka blokuje zmianę adresu.
    }
  }

  function render({ connecting, online, peerCount: total, code }, isHost) {
    if (connecting) {
      netPill.className = 'net-pill connecting';
      netPill.textContent = 'Łączenie...';
      roomRoleTag.textContent = 'Łączenie...';
    } else if (online) {
      netPill.className = 'net-pill online';
      netPill.textContent = `Online • ${total} os. • ${isHost ? 'Host' : 'Gość'}`;
      roomRoleTag.textContent = isHost ? 'Jesteś Hostem' : 'Gość';
      peerCountLabel.textContent = total === 1 ? '1 osoba' : total < 5 ? `${total} osoby` : `${total} osób`;
      activeRoomCode.textContent = code;
    } else {
      netPill.className = 'net-pill offline';
      netPill.textContent = 'Offline';
      roomRoleTag.textContent = 'Lokalnie';
    }
    p2pDisconnected.classList.toggle('hidden', online || connecting);
    p2pConnected.classList.toggle('hidden', !online && !connecting);
  }

  function joinFromLink() {
    const code = new URLSearchParams(window.location.search).get('room');
    if (!code) return false;
    roomCodeInput.value = code.toUpperCase();
    onJoin(code);
    return true;
  }

  const savedNick = localStorage.getItem('chess3_nick');
  nickInput.value = savedNick || `Gracz${Math.floor(100 + Math.random() * 900)}`;
  nickInput.addEventListener('change', () => {
    const nick = getNick();
    localStorage.setItem('chess3_nick', nick);
    onNickChange(nick);
  });

  createRoomBtn.addEventListener('click', () => {
    const code = generateRoomCode();
    roomCodeInput.value = code;
    onJoin(code);
  });
  joinRoomBtn.addEventListener('click', () => onJoin(roomCodeInput.value));
  roomCodeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') onJoin(roomCodeInput.value);
  });
  leaveRoomBtn.addEventListener('click', onLeave);
  copyLinkBtn.addEventListener('click', async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      notice('Link do pokoju skopiowany do schowka!');
    } catch {
      notice(`Skopiuj ręcznie: ${url}`);
    }
  });

  return { getNick, notice, setRoomLink, render, joinFromLink };
}
