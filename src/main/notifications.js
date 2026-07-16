const { Notification } = require('electron');

// Plain system notification. Clicking it (body only — no action buttons,
// those proved unreliable across Windows notification settings) opens the
// main window so the user can act on the real button there.
function showNotification({ title, body, silent, onClick }) {
  if (!Notification.isSupported()) return null;
  const n = new Notification({ title, body, silent: Boolean(silent) });
  if (onClick) n.on('click', onClick);
  n.show();
  return n;
}

module.exports = { showNotification };
