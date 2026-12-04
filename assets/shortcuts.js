export function shortcutAction(event, {editing = false, answer = false, dialog = false} = {}) {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.isComposing)
    return null;
  if (editing) return answer && !dialog && event.key === 'Enter' ? 'submit' : null;
  if (dialog) return event.key === 'Escape' ? 'close-dialog' : null;
  if (event.key === '?') return 'shortcuts';
  if (/^[123]$/.test(event.key)) return 'hint:' + event.key;
  if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'n') return 'next-question';
  return null;
}
export function attachShortcuts({app, dialog, handle}) {
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const editing = Boolean(
      target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'),
    );
    const action = shortcutAction(event, {editing, answer: target?.id === 'answer', dialog: dialog.open});
    if (!action) return;
    if (action === 'submit') {
      if (!target.form) return;
      event.preventDefault();
      target.form.requestSubmit();
      return;
    }
    if (action === 'shortcuts' || action === 'close-dialog') {
      event.preventDefault();
      handle(action);
      return;
    }
    const selector =
      action === 'next-question'
        ? '[data-action="continue"], [data-action="social:next"], .result-actions [data-action^="play:"]'
        : '[data-action="' + action + '"]';
    const button = [...app.querySelectorAll(selector)].find((item) => !item.disabled && item.getClientRects().length);
    if (!button) return;
    event.preventDefault();
    button.click();
  });
}
