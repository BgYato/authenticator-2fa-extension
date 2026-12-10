import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccount, sortAccounts } from '../src/lib/accounts.js';

const acc = (issuer, account = '', pinned) => createAccount({ secret: 'JBSWY3DPEHPK3PXP', issuer, account, pinned });
const names = (list) => list.map((a) => a.issuer || a.account);

test('pinned solo es true si se indica explícitamente', () => {
  assert.equal(acc('A').pinned, false);
  assert.equal(acc('A', '', true).pinned, true);
  assert.equal(createAccount({ secret: 'JBSWY3DPEHPK3PXP', pinned: 'true' }).pinned, false);
});

test('por orden de alta, con las fijadas primero', () => {
  const list = [acc('Zeta'), acc('alfa'), acc('Mi banco', '', true), acc('Beta')];
  assert.deepEqual(names(sortAccounts(list, 'added')), ['Mi banco', 'Zeta', 'alfa', 'Beta']);
  assert.deepEqual(names(list), ['Zeta', 'alfa', 'Mi banco', 'Beta'], 'no modifica el original');
});

test('alfabético sin distinguir mayúsculas ni acentos, y por cuenta si coincide el servicio', () => {
  const list = [acc('zeta'), acc('Écija'), acc('GitHub', 'work'), acc('', 'anon'), acc('github', 'personal'), acc('Banco', '', true)];
  const sorted = sortAccounts(list, 'name');
  assert.deepEqual(names(sorted), ['Banco', 'anon', 'Écija', 'github', 'GitHub', 'zeta']);
  assert.deepEqual(sorted.slice(3, 5).map((a) => a.account), ['personal', 'work']);
});

test('números en orden natural', () => {
  assert.deepEqual(names(sortAccounts([acc('Cuenta 10'), acc('Cuenta 2')], 'name')), ['Cuenta 2', 'Cuenta 10']);
});
