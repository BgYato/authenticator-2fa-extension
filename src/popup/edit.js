import { parseDomains } from '../lib/sites.js';
import { buildOtpauthUri } from '../lib/otpauth.js';
import { encodeQr } from '../lib/qrencode.js';
import { $, toast, t } from '../ui/dom.js';
import { state, show, persist, confirmButton, requirePassword, copyCode, onShow } from './ui.js';

const currentAccount = () => state.accounts.find((a) => a.id === state.editingId);

export function openEdit(id) {
  const acc = state.accounts.find((a) => a.id === id);
  if (!acc) return;
  state.editingId = id;
  const form = $('#edit-form');
  form.issuer.value = acc.issuer;
  form.account.value = acc.account;
  form.domains.value = (acc.domains || []).join(', ');
  form.pinned.checked = acc.pinned === true;
  show('edit');
}

$('#edit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const acc = currentAccount();
  if (!acc) return show('main');
  const form = e.currentTarget;
  acc.issuer = form.issuer.value.trim();
  acc.account = form.account.value.trim();
  acc.domains = parseDomains(form.domains.value);
  acc.ignoredDomains = (acc.ignoredDomains || []).filter((d) => !acc.domains.includes(d));
  acc.pinned = form.pinned.checked;
  await persist();
  toast(t('edit.saved'));
  show('main');
});

confirmButton($('#btn-delete'), () => t('edit.confirm'), async () => {
  state.accounts = state.accounts.filter((a) => a.id !== state.editingId);
  state.codes.delete(state.editingId);
  await persist();
  toast(t('edit.deleted'));
  show('main');
});

// --- Pasar a otra app ----------------------------------------------------------------------
// El QR contiene la clave secreta: se pide la contraseña (como al exportar la copia) y se
// borra cada vez que se abre Editar, para que no reaparezca en otra cuenta ni más tarde.

function hideTransfer() {
  const canvas = $('#transfer-qr');
  canvas.width = canvas.height = 0;
  $('#transfer').hidden = true;
  $('#btn-transfer').hidden = false;
}
onShow('edit', hideTransfer);

/** Dibuja el QR en el canvas: oscuro sobre blanco (también en tema oscuro) con zona de silencio. */
function drawQr(canvas, text) {
  const modules = encodeQr(text);
  const QUIET = 4;
  const count = modules.length + QUIET * 2;
  const scale = Math.max(2, Math.floor(232 / count)); // cabe en el popup y cada módulo es nítido
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.height = count * scale * dpr;
  canvas.style.width = canvas.style.height = `${count * scale}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, count * scale, count * scale);
  ctx.fillStyle = '#000';
  modules.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect((x + QUIET) * scale, (y + QUIET) * scale, scale, scale);
  }));
}

$('#btn-transfer').addEventListener('click', async () => {
  const acc = currentAccount();
  if (!acc || !(await requirePassword(t('edit.transferPrompt')))) return;
  drawQr($('#transfer-qr'), buildOtpauthUri(acc));
  $('#btn-transfer').hidden = true;
  $('#transfer').hidden = false;
});

$('#btn-copy-uri').addEventListener('click', async () => {
  const acc = currentAccount();
  if (acc) await copyCode(buildOtpauthUri(acc));
});
