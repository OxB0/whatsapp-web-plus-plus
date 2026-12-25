// Connects the scripts that run in WhatsApp's own world (they cannot use the
// extension's storage) with the saved switches, the saved messages and the popup.
(() => {
  const NOTE_DAYS = 30;
  const MAX_NOTES = 3000;
  const root = document.documentElement;
  const storage = chrome.storage.local;
  const apply = (settings) => { root.dataset.wptSettings = JSON.stringify(settings); };
  const send = (type, detail) => document.dispatchEvent(new CustomEvent(type, { detail }));

  storage.get(DEFAULTS).then(apply);
  chrome.storage.onChanged.addListener((changes) => {
    if (Object.keys(changes).some((key) => key in DEFAULTS)) storage.get(DEFAULTS).then(apply);
  });

  // ---------- saved messages ----------

  // Drops what is too old, and returns the rest.
  async function readNotes() {
    const oldest = Date.now() - NOTE_DAYS * 24 * 60 * 60 * 1000;
    const all = Object.entries(await storage.get(null))
      .filter(([key]) => key.startsWith(NOTE_PREFIX))
      .sort((a, b) => b[1].time - a[1].time);
    const keep = all.filter(([, note], i) => i < MAX_NOTES && note.time > oldest);
    if (keep.length < all.length) await storage.remove(all.slice(keep.length).map(([key]) => key));
    return keep.map(([, note]) => note);
  }

  const failed = (err) => console.warn(`[WhatsApp Web ++] saved messages: ${err.message}`);

  document.addEventListener('wpt-notes-load', () => {
    readNotes().then((notes) => send('wpt-notes', JSON.stringify(notes))).catch(failed);
  });
  // One at a time, so that saving and forgetting the same message stay in order.
  let queue = Promise.resolve();
  const run = (job) => { queue = queue.then(job).catch(failed); };
  document.addEventListener('wpt-note-save', (event) => {
    const note = JSON.parse(event.detail);
    run(() => storage.set({ [NOTE_PREFIX + note.id]: { ...note, time: Date.now() } }));
  });
  document.addEventListener('wpt-note-forget', (event) => {
    run(() => storage.remove(NOTE_PREFIX + event.detail));
  });

  // ---------- popup ----------

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'health') sendResponse(JSON.parse(root.dataset.wptHealth || '{}'));
  });
})();
