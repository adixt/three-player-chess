import { formatPeerCount, t } from '../i18n/i18n.js';
import { generateRoomCode } from '../online/room.js';
import { renderQrCodeSvg } from './qr-code.js';

const RELAY_LABELS = {
  nostr: 'Nostr',
  mqtt: 'MQTT',
  auto: 'Auto',
};

function qualityLabel(quality) {
  if (quality === 'good') return t('p2p.qualityGood');
  if (quality === 'fair') return t('p2p.qualityFair');
  if (quality === 'poor') return t('p2p.qualityPoor');
  return '';
}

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
    return nickInput.value.trim() || t('p2p.defaultNick');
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
        if (roomQrCaption) roomQrCaption.textContent = t('p2p.qrCaptionRoom', { code });
      } catch (error) {
        if (roomQrCaption) roomQrCaption.textContent = t('p2p.qrError', { message: error.message });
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
      netPill.textContent = t('p2p.netSpectator');
      roomRoleTag.textContent = t('p2p.roleObserver');
    } else if (connecting) {
      netPill.className = 'net-pill connecting';
      netPill.textContent = t('p2p.netConnecting');
      roomRoleTag.textContent = t('p2p.netConnecting');
    } else if (online) {
      const pingSuffix = pingMs !== null ? ` • ${pingMs} ms` : '';
      const role = isHost ? t('p2p.roleHost') : t('p2p.roleGuest');
      netPill.className = 'net-pill online';
      netPill.textContent = `${t('p2p.netOnline', { count: total, role })}${pingSuffix}`;
      roomRoleTag.textContent = isSeated
        ? (isHost ? t('p2p.roleYouHost') : t('p2p.roleGuest'))
        : `${role} • ${t('p2p.roleObserver')}`;
      peerCountLabel.textContent = formatPeerCount(total);
      activeRoomCode.textContent = code;
      if (relayBadge) relayBadge.textContent = RELAY_LABELS[relay] || relay;
      if (pingBadge) {
        if (total < 2 || pingMs === null) {
          pingBadge.className = 'ping-badge';
          pingBadge.textContent = t('p2p.waitingPing');
        } else {
          pingBadge.className = `ping-badge ${quality}`;
          pingBadge.textContent = `${pingMs} ms • ${qualityLabel(quality)}`;
        }
      }
      renderQrIfVisible(code);
    } else {
      netPill.className = 'net-pill offline';
      netPill.textContent = t('p2p.netOffline');
      roomRoleTag.textContent = t('p2p.local');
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
  nickInput.value = savedNick || `${t('p2p.defaultNick')}${Math.floor(100 + Math.random() * 900)}`;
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
      notice(t('p2p.linkCopied'));
    } catch {
      notice(t('p2p.linkManual', { url }));
    }
  });

  return { getNick, getRelay, notice, setRoomLink, render, joinFromLink };
}
