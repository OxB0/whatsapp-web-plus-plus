const byId = (id) => document.getElementById(id);

// The popup files are read fresh from disk, but Chrome keeps running the
// version it loaded until the extension is reloaded.
const FILES_VERSION = 3.6;

// Which hooks a switch depends on (see features.js).
const HOOKS = {
  keepDeleted: ['messages'],
  keepEdits: ['messages'],
  saveNotes: ['messages'],
  showDevice: ['messages'],
  hideStatus: ['hideStatus'],
  hideRead: ['hideRead', 'hidePlayed'],
  hideTyping: ['hideTyping'],
  hideOnline: ['hideOnline'],
};

function addOption(card, option, value) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: value, id: option.key });
  input.addEventListener('change', () => chrome.storage.local.set({ [option.key]: input.checked }));
  const text = document.createElement('span');
  text.append(option.label);
  if (option.hint) text.append(Object.assign(document.createElement('small'), { textContent: option.hint }));
  label.append(input, text);
  card.append(label);
}

async function askWhatsApp(type) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return chrome.tabs.sendMessage(tab.id, { type });
}

async function showSaved() {
  const keys = Object.keys(await chrome.storage.local.get(null)).filter((key) => key.startsWith(NOTE_PREFIX));
  const clear = byId('clear');
  clear.hidden = !keys.length;
  clear.textContent = `Delete ${keys.length} saved message${keys.length === 1 ? '' : 's'}`;
  clear.onclick = async () => {
    await chrome.storage.local.remove(keys);
    byId('status').textContent = 'Deleted from this computer. Messages already on the screen stay until you refresh.';
    showSaved();
  };
}

async function showHealth() {
  const status = byId('status');
  status.hidden = false;
  let health;
  try {
    health = await askWhatsApp('health');
  } catch {
    status.textContent = 'Changes apply right away. If WhatsApp Web is already open and nothing happens, refresh it once.';
    return;
  }
  const broken = OPTIONS.filter((option) => (HOOKS[option.key] || []).some((hook) => health[hook] === 'missing'));
  for (const option of broken) {
    byId(option.key).nextSibling.append(
      Object.assign(document.createElement('small'), { className: 'problem', textContent: 'Not fully working: WhatsApp changed this part.' })
    );
  }
  status.textContent = broken.length ? 'Some switches need an update to this extension.' : 'Connected to WhatsApp Web.';
}

async function start() {
  if (parseFloat(chrome.runtime.getManifest().version) < FILES_VERSION) {
    byId('outdated').hidden = false;
    byId('update').addEventListener('click', () => chrome.runtime.reload());
    return;
  }
  const values = await chrome.storage.local.get(DEFAULTS);
  let group;
  let card;
  for (const option of OPTIONS) {
    if (option.group !== group) {
      group = option.group;
      card = Object.assign(document.createElement('div'), { className: 'card' });
      byId('options').append(Object.assign(document.createElement('h2'), { textContent: group }), card);
    }
    addOption(card, option, values[option.key]);
  }
  showSaved();
  showHealth();
}
start();
