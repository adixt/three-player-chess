import { generateRoomCode } from '../online/room.js';
import { renderQrCodeSvg } from './qr-code.js';

const QUALITY_LABELS = {
  good: 'Dobre',
  fair: 'Średnie',
  poor: 'Słabe',
};

const RELAY_LABELS = {
  nostr: 'Nostr',
  mqtt: 'MQTT',
  auto: 'Auto',
};

export function createRoomPanel({
  nickInput, roomCodeInput, relaySelect, createRoomBtn, joinRoomBtn, copyLinkBtn, showQrBtn, leaveRoomBtn,
  roomQrBox, roomQrCanvas, roomQrCaption, readyLobbyToggle,
  p2pNotice, netPill, roomRoleTag, peerCountLabel, activeRoomCode, relayBadge, pingBadge,
  p2pDisconnected, p2pConnected,
  onJoin, onLeave, onNickChange, onToggleReadyLobby,
}) {
  let qrVisible = false;
  let lastQrUrl = '';

  function getNick() {
    return nickInput.value.trim() || 'Gracz';
  }

  function getRelay() {
    return relaySelect?.value || 'auto';
  }

  function notice(text) {
    p2pNotice.textContent = text;
  }

  function getRoomShareUrl(code) {
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code);
      return url.toString();
    } catch {
      return code ? `?room=${encodeURIComponent(code)}` : window.location.href;
    }
  }

  function renderQrIfVisible(code) {
    if (!roomQrBox || !roomQrCanvas) return;
    const shouldShow = qrVisible && Boolean(code);
    roomQrBox.classList.toggle('hidden', !shouldShow);
    showQrBtn?.setAttribute('aria-expanded', String(shouldShow));
    showQrBtn?.classList.toggle('active', shouldShow);
    if (!shouldShow) return;
    const shareUrl = getRoomShareUrl(code);
    if (shareUrl !== lastQrUrl || !roomQrCanvas.firstElementChild) {
      try {
        renderQrCodeSvg(roomQrCanvas, shareUrl);
        lastQrUrl = shareUrl;
        if (roomQrCaption) roomQrCaption.textContent = `Zeskanuj kod QR, aby dołączyć do pokoju ${code}`;
      } catch (error) {
        if (roomQrCaption) roomQrCaption.textContent = `Nie udało się wygenerować kodu QR: ${error.message}`;
      }
    }
  }

  function setRoomLink(code) {
    if (!code) {
      qrVisible = false;
      lastQrUrl = '';
      renderQrIfVisible('');
    }
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code);
      else url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Gra działa również wtedy, gdy przeglądarka blokuje zmianę adresu.
    }
  }

  function render(
    { connecting, online, peerCount: total, code, pingMs = null, quality = 'unknown', relay = 'auto' },
    isHost,
    { isSeated = true, spectatorMode = false, readyLobby = null, canToggleReadyLobby = false } = {}
  ) {
    if (spectatorMode) {
      netPill.className = 'net-pill spectator';
      netPill.textContent = 'Powtórka (Obserwator)';
      roomRoleTag.textContent = 'Obserwator';
    } else if (connecting) {
      netPill.className = 'net-pill connecting';
      netPill.textContent = 'Łączenie...';
      roomRoleTag.textContent = 'Łączenie...';
    } else if (online) {
      const pingSuffix = pingMs !== null ? ` • ${pingMs} ms` : '';
      netPill.className = 'net-pill online';
      netPill.textContent = `Online • ${total} os. • ${isHost ? 'Host' : 'Gość'}${pingSuffix}`;
      roomRoleTag.textContent = isSeated
        ? (isHost ? 'Jesteś Hostem' : 'Gość')
        : `${isHost ? 'Host' : 'Gość'} • Obserwator`;
      peerCountLabel.textContent = total === 1 ? '1 osoba' : total < 5 ? `${total} osoby` : `${total} osób`;
      activeRoomCode.textContent = code;
      if (relayBadge) relayBadge.textContent = RELAY_LABELS[relay] || relay;
      if (pingBadge) {
        if (total < 2 || pingMs === null) {
          pingBadge.className = 'ping-badge';
          pingBadge.textContent = 'Oczekiwanie…';
        } else {
          pingBadge.className = `ping-badge ${quality}`;
          pingBadge.textContent = `${pingMs} ms • ${QUALITY_LABELS[quality] || ''}`;
        }
      }
      renderQrIfVisible(code);
    } else {
      netPill.className = 'net-pill offline';
      netPill.textContent = 'Offline';
      roomRoleTag.textContent = 'Lokalnie';
      if (relayBadge) relayBadge.textContent = '—';
      if (pingBadge) {
        pingBadge.className = 'ping-badge';
        pingBadge.textContent = '—';
      }
      qrVisible = false;
      renderQrIfVisible('');
    }
    if (readyLobbyToggle) {
      readyLobbyToggle.checked = Boolean(readyLobby?.enabled);
      readyLobbyToggle.disabled = !online || !isHost || !canToggleReadyLobby;
    }
    p2pDisconnected.classList.toggle('hidden', online || connecting);
    p2pConnected.classList.toggle('hidden', !online && !connecting);
  }

  function joinFromLink() {
    const code = new URLSearchParams(window.location.search).get('room');
    if (!code) return false;
    roomCodeInput.value = code.toUpperCase();
    onJoin(code, getRelay());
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
    onJoin(code, getRelay());
  });
  joinRoomBtn.addEventListener('click', () => onJoin(roomCodeInput.value, getRelay()));
  roomCodeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') onJoin(roomCodeInput.value, getRelay());
  });
  leaveRoomBtn.addEventListener('click', onLeave);
  showQrBtn?.addEventListener('click', () => {
    const code = activeRoomCode?.textContent?.trim();
    if (!code || code === '---') return;
    qrVisible = !qrVisible;
    renderQrIfVisible(code);
  });
  readyLobbyToggle?.addEventListener('change', () => {
    onToggleReadyLobby?.(readyLobbyToggle.checked);
  });
  copyLinkBtn.addEventListener('click', async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      notice('Link do pokoju skopiowany do schowka!');
    } catch {
      notice(`Skopiuj ręcznie: ${url}`);
    }
  });

  return { getNick, getRelay, notice, setRoomLink, render, joinFromLink };
}
