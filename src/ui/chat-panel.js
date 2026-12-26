import { escapeHtml } from './escape-html.js';

export function createChatPanel({ messages, form, input, quickButtons, onSend }) {
  function add(author, text, isSystem = false, seatId = null) {
    const message = document.createElement('div');
    message.className = `chat-msg${isSystem ? ' system' : ''}`;
    if (isSystem) {
      message.textContent = text;
    } else {
      const tagClass = Number.isInteger(seatId) && seatId >= 0 ? ` tag-p${seatId}` : '';
      message.innerHTML = `<span class="chat-author${tagClass}">${escapeHtml(author)}:</span>${escapeHtml(text)}`;
    }
    messages.appendChild(message);
    messages.scrollTop = messages.scrollHeight;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSend(input.value);
    input.value = '';
  });
  quickButtons.forEach((button) => {
    button.addEventListener('click', () => onSend(button.dataset.quick));
  });

  return { add, system: (text) => add('System', text, true) };
}
