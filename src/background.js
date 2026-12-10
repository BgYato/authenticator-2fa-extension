// Service worker: aplica el bloqueo aunque el popup no se abra.
//  - Bloquea la bóveda en cuanto se bloquea la pantalla del equipo.
//  - Comprueba cada minuto el tiempo de inactividad y borra la clave de la sesión al vencer.
//  - Vacía el portapapeles unos segundos después de copiar un código (vía documento offscreen),
//    salvo que ya contenga otra cosa (si se concedió el permiso opcional clipboardRead).
//  - Menú contextual «Rellenar código 2FA» en los campos de texto.

import { lock, enforceAutoLock, getSessionKey, loadAccounts, getSettings } from './lib/vault.js';
import { generateCode } from './lib/totp.js';
import { hostOf, siteCheck } from './lib/sites.js';
import { fillInTab } from './lib/autofill.js';
import { initI18n, t } from './lib/i18n.js';

const ALARM = 'autolock';

async function ensureAlarm() {
  if (!(await chrome.alarms.get(ALARM))) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  syncMenu();
});
chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  syncMenu();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) enforceAutoLock();
});

const OFFSCREEN_URL = 'src/offscreen/clipboard.html';
let creating = null;

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: ['CLIPBOARD'],
      justification: 'Vaciar el portapapeles tras copiar un código 2FA',
    })
    .finally(() => (creating = null));
  await creating;
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'schedule-clipboard-clear') {
    const delayMs = Math.min(Math.max(Number(msg.seconds) || 0, 5), 600) * 1000;
    // Con el permiso opcional clipboardRead, el documento offscreen comprueba antes de borrar
    // que el portapapeles sigue conteniendo el código (y no algo que se copió después).
    const code = typeof msg.code === 'string' ? msg.code : null;
    Promise.all([ensureOffscreen(), chrome.permissions.contains({ permissions: ['clipboardRead'] })])
      .then(([, canRead]) =>
        chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'clear-clipboard',
          delayMs,
          expected: canRead ? code : null,
        }),
      );
  } else if (msg?.type === 'clipboard-cleared') {
    chrome.offscreen.closeDocument().catch(() => {});
  }
});

// --- Menú contextual -------------------------------------------------------------------------
// Pulsarlo da a la extensión el mismo acceso que pulsar el icono (activeTab), solo en esa pestaña.
// Rellena directamente si una única cuenta TOTP es de confianza para el sitio del campo; si no
// (bloqueada, varias cuentas, ninguna, HOTP o un sitio dudoso) abre el popup, que se encarga de
// elegir la cuenta y de los avisos antiphishing, y rellena luego ese mismo campo.

const MENU = 'fill-code';

let menuQueue = Promise.resolve();

/** Crea el menú con el idioma de Ajustes; solo se muestra si está activado rellenar en la página. */
function syncMenu() {
  // En cola: dos llamadas seguidas (instalar + cambiar un ajuste) no deben crear el id dos veces.
  menuQueue = menuQueue.then(buildMenu).catch(console.error);
  return menuQueue;
}

async function buildMenu() {
  await initI18n();
  const { autofill } = await getSettings();
  await chrome.contextMenus.removeAll();
  await chrome.contextMenus.create({
    id: MENU,
    title: t('menu.fill'),
    contexts: ['editable'],
    documentUrlPatterns: ['http://*/*', 'https://*/*'],
    visible: autofill,
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) syncMenu();
});

async function flashBadge(tabId, text, color) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeText({ tabId, text });
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 2500);
}

async function openPopup(tabId) {
  try {
    await chrome.action.openPopup(); // Chrome 127+
  } catch {
    flashBadge(tabId, '•••', '#1a73e8'); // sin popup automático: se indica que hay que abrirlo
  }
}

async function fillFromMenu(info, tab) {
  if (tab?.id == null) return;
  const frameId = info.frameId ?? 0;
  // El popup, si hace falta abrirlo, rellenará este mismo campo.
  await chrome.storage.session.set({ contextFill: { tabId: tab.id, frameId, at: Date.now() } });

  const key = await getSessionKey();
  if (!key) return openPopup(tab.id);

  // Se comprueba el sitio del marco donde está el campo, que es quien recibirá el código.
  const host = hostOf(info.frameUrl || info.pageUrl || tab.url);
  const accounts = await loadAccounts(key);
  const trusted = accounts.filter((a) => a.type !== 'hotp' && siteCheck(a, host) === 'trusted');
  if (trusted.length !== 1) return openPopup(tab.id);

  const { autoSubmit } = await getSettings();
  const code = await generateCode(trusted[0]);
  if (await fillInTab(tab.id, code, { frameId, focused: true, submit: autoSubmit })) {
    await chrome.storage.session.remove('contextFill');
    flashBadge(tab.id, '✓', '#188038');
  } else {
    openPopup(tab.id);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU) fillFromMenu(info, tab).catch(console.error);
});

chrome.idle.onStateChanged.addListener((state) => {
  if (state === 'locked') lock();
});

// La sesión solo es legible desde páginas de la propia extensión (nunca desde content scripts).
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

ensureAlarm();
