// Native dialogs can match :focus-visible on controls autofocused after a pointer opens them.
(() => {
  const root = document.documentElement;
  window.addEventListener('pointerdown', () => {
    root.dataset.aifectInput = 'pointer';
  }, { capture: true, passive: true });
  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || ['Alt', 'Control', 'Meta', 'Shift'].includes(event.key)) return;
    // Typing into a pointer-focused comment keeps its quiet border until focus navigates.
    if (event.target.matches?.('textarea[data-comment-input]') && event.key !== 'Tab' && event.key !== 'Escape') return;
    root.dataset.aifectInput = 'keyboard';
  }, true);
})();
