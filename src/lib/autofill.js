// Rellena el código 2FA en la pestaña (solo con acceso de activeTab: tras pulsar el icono,
// el atajo o la opción del menú contextual).

/**
 * Se inyecta en la página: debe ser autocontenida (sin referencias externas).
 * Devuelve true si encontró un campo de código y lo rellenó.
 *  focused: usar el campo que tiene el foco (el del clic derecho) antes que la heurística.
 *  submit:  tras rellenar, pulsar el botón de enviar/continuar del formulario.
 */
function fillOtpInPage(code, { focused = false, submit = false } = {}) {
  const HINT = /one.?time|otp|2fa|two.?factor|mfa|totp|token|verif|auth|security.?code|c[oó]digo|code|pin/i;
  const AVOID = /search|buscar|zip|postal|phone|tel[eé]fono|coupon|cup[oó]n|promo|captcha|e-?mail|correo|user|usuario|name|nombre/i;
  const TYPES = ['text', 'tel', 'number', 'password'];
  // Texto de los botones que envían el código (es, en, pt, fr).
  const SUBMIT = /verif|continu|submit|send|enviar|envoyer|confirm|valid|sign.?in|log.?in|iniciar|entrar|acceder|acessar|connexion|next|siguiente|pr[oó]xim|suivant|aceptar|accept|ok\b|done|listo/i;
  const CANCEL = /cancel|back|volver|atr[aá]s|voltar|retour|resend|reenviar|renvoyer|another|otro|outro|autre/i;

  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const usable = (el) =>
    el instanceof HTMLInputElement && !el.disabled && !el.readOnly && TYPES.includes(el.type) && visible(el);
  const describe = (el) =>
    [el.name, el.id, el.placeholder, el.autocomplete, el.getAttribute('aria-label'),
      ...[...(el.labels || [])].map((l) => l.textContent)].join(' ');
  const setValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    el.focus();
    setter.call(el, value); // compatible con React/Vue, que interceptan .value
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const fillBoxes = (boxes) => boxes.slice(0, code.length).forEach((el, i) => setValue(el, code[i]));

  // El botón que envía el código: el de envío del formulario o, en webs sin <form>,
  // un botón cercano cuyo texto lo parezca. Nunca uno de cancelar, volver o reenviar.
  const findSubmit = (field) => {
    const label = (b) => `${b.textContent} ${b.value || ''} ${b.getAttribute('aria-label') || ''}`;
    const ok = (b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b) && !CANCEL.test(label(b));
    const form = field.form;
    if (form) {
      const inForm = [...form.querySelectorAll('button, input[type=submit], input[type=image]')]
        .filter((b) => (b.type === 'submit' || b.type === 'image') && ok(b));
      return inForm.find((b) => SUBMIT.test(label(b))) || inForm[0] || null;
    }
    let scope = field.parentElement;
    for (let depth = 0; scope && depth < 6; depth++, scope = scope.parentElement) {
      const btn = [...scope.querySelectorAll('button, [role=button], input[type=submit]')]
        .find((b) => ok(b) && SUBMIT.test(label(b)));
      if (btn) return btn;
    }
    return null;
  };
  const done = (field) => {
    if (!submit) return true;
    // Espera a que la web procese el valor (React, validaciones…); si ya envió sola, no repite.
    setTimeout(() => {
      if (!field.isConnected) return;
      const btn = findSubmit(field);
      if (btn) btn.click();
      // Formulario sin botón de envío (se envía con Enter): se envía directamente.
      else if (field.form && !field.form.querySelector('button:not([type]), [type=submit], [type=image]')) {
        field.form.requestSubmit();
      }
    }, 400);
    return true;
  };

  const inputs = [...document.querySelectorAll('input')].filter(usable);
  const n = code.length;
  const boxesOf = (list) => list.filter((el) => el.maxLength === 1 && el.type !== 'password');

  // 0. El campo del clic derecho (bajando por shadow DOM si hace falta).
  if (focused) {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (usable(active)) {
      if (active.maxLength !== 1) {
        setValue(active, code);
        return done(active);
      }
      // Una casilla por dígito: se reparte desde la primera del grupo.
      const scope = active.getRootNode();
      const boxes = boxesOf([...scope.querySelectorAll('input')].filter(usable));
      if (boxes.length >= n) {
        fillBoxes(boxes);
        return done(boxes[n - 1]);
      }
    }
  }

  // 1. El estándar: autocomplete="one-time-code".
  const standard = inputs.filter((el) => el.autocomplete === 'one-time-code');
  if (standard.length === 1 || (standard.length > 1 && standard.every((el) => el.maxLength === 1))) {
    if (standard.length === 1) setValue(standard[0], code);
    else fillBoxes(standard);
    return done(standard[Math.min(n, standard.length) - 1]);
  }

  // 2. Una casilla por dígito.
  const boxes = boxesOf(inputs);
  if (boxes.length >= n && boxes.length <= 8) {
    fillBoxes(boxes);
    return done(boxes[n - 1]);
  }

  // 3. Un campo que parece de código por su nombre, etiqueta o formato.
  const fitsLength = (el) => el.maxLength === -1 || (el.maxLength >= n && el.maxLength <= 12);
  const candidates = inputs.filter((el) => {
    if (!fitsLength(el)) return false;
    const text = describe(el);
    if (AVOID.test(text)) return false;
    if (HINT.test(text)) return true;
    return el.type !== 'password' && el.inputMode === 'numeric' && el.maxLength >= 6 && el.maxLength <= 8;
  });
  // Si hay varios, el que tenga el foco o, si no, el primero vacío.
  const target = candidates.length === 1
    ? candidates[0]
    : candidates.find((el) => el === document.activeElement) || candidates.find((el) => !el.value);
  if (target) {
    setValue(target, code);
    return done(target);
  }
  return false;
}

/**
 * Intenta rellenar el código; devuelve false si no hay campo o no hay acceso a la pestaña.
 *  frameId: el marco donde está el campo (el del clic derecho); por defecto, el principal.
 */
export async function fillInTab(tabId, code, { frameId, focused = false, submit = false } = {}) {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: frameId ? { tabId, frameIds: [frameId] } : { tabId },
      func: fillOtpInPage,
      args: [code, { focused, submit }],
    });
    return res?.result === true;
  } catch {
    return false; // página sin acceso (chrome://, Web Store, otra web tras navegar…)
  }
}
