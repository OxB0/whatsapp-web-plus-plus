const byId = (id) => document.getElementById(id);
const { t } = wptText;

// The popup files are read fresh from disk, but Chrome keeps running the
// version it loaded until the extension is reloaded.
const FILES_VERSION = 3.8;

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
  const hint = t(`${option.key}Hint`);
  text.append(t(option.key));
  if (hint) text.append(Object.assign(document.createElement('small'), { textContent: hint }));
  label.append(input, text);
  card.append(label);
}

function addGroup(name) {
  const card = Object.assign(document.createElement('div'), { className: 'card' });
  byId('options').append(Object.assign(document.createElement('h2'), { textContent: t(name) }), card);
  return card;
}

function addLanguage(value) {
  const label = document.createElement('label');
  const select = Object.assign(document.createElement('select'), { id: 'language' });
  for (const [code, name] of [['', t('automatic')], ...Object.entries(wptText.NAMES)]) select.add(new Option(name, code));
  select.value = value;
  select.addEventListener('change', async () => {
    await chrome.storage.local.set({ language: select.value });
    location.reload();
  });
  label.append(t('language'), select);
  addGroup('language').append(label);
}

async function askWhatsApp(type) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return chrome.tabs.sendMessage(tab.id, { type });
}

async function showSaved() {
  const keys = Object.keys(await chrome.storage.local.get(null)).filter((key) => key.startsWith(NOTE_PREFIX));
  const clear = byId('clear');
  clear.hidden = !keys.length;
  clear.textContent = t(keys.length === 1 ? 'clearOne' : 'clear', { n: keys.length });
  clear.onclick = async () => {
    await chrome.storage.local.remove(keys);
    byId('status').textContent = t('cleared');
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
    status.textContent = t('notConnected');
    return;
  }
  const broken = OPTIONS.filter((option) => (HOOKS[option.key] || []).some((hook) => health[hook] === 'missing'));
  for (const option of broken) {
    byId(option.key).nextSibling.append(
      Object.assign(document.createElement('small'), { className: 'problem', textContent: t('broken') })
    );
  }
  status.textContent = broken.length ? t('someBroken') : t('connected');
}

async function start() {
  const values = await chrome.storage.local.get(DEFAULTS);
  wptText.choose(values.language);
  document.documentElement.lang = wptText.lang();
  document.documentElement.dir = wptText.dir();
  for (const element of document.querySelectorAll('[data-text]')) element.textContent = t(element.dataset.text);
  if (parseFloat(chrome.runtime.getManifest().version) < FILES_VERSION) {
    byId('outdated').hidden = false;
    byId('update').addEventListener('click', () => chrome.runtime.reload());
    return;
  }
  let group;
  let card;
  for (const option of OPTIONS) {
    if (option.group !== group) {
      group = option.group;
      card = addGroup(group);
    }
    addOption(card, option, values[option.key]);
  }
  addLanguage(values.language);
  showSaved();
  showHealth();
}
start();
