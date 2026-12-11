const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(process.env.RENTOS_LANDING_HTML || path.join(__dirname, '../index.html'), 'utf8');
const scripts = Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g), match => match[1]);
const entry = fs.readFileSync(process.env.RENTOS_SEARCH_ENTRY || path.join(__dirname, '../assets/search-entry.js'), 'utf8');
const attribution = scripts.find(script => script.includes('var campaign=rentosSearchEntry'));
const campaignSetup = attribution.slice(0, attribution.indexOf('  var fab='));
const metrika = scripts.find(script => script.includes('function loadMetrika'));

function visit({ referrer, query = '?ref=plentyclub', savedRef, acceptCookies = false, session = new Map(), page = '/' }) {
  const calls = [];
  const consent = [];
  const links = [{ href: 'https://app.rentos.online/?tariff=monthly_2' }, { href: 'https://app.rentos.online/login' }];
  const window = {
    location: new URL('https://rentos.online' + page + query),
    history: {
      replaceState(_state, _title, url) { window.location = new URL(url); },
    },
  };
  const document = {
    referrer,
    cookie: savedRef ? 'rentos_ref=' + savedRef : '',
    querySelectorAll: () => links,
    getElementById: () => ({ addEventListener(_type, listener) { consent.push(listener); } }),
  };
  const context = vm.createContext({
    window, document, URL, URLSearchParams,
    sessionStorage: { getItem: key => session.get(key), setItem: (key, value) => session.set(key, value), removeItem: key => session.delete(key) },
    localStorage: { getItem: () => acceptCookies ? '1' : null },
    fetch(url, { body }) { calls.push({ url, body: JSON.parse(body) }); return Promise.resolve(); },
  });
  vm.runInContext(entry + campaignSetup + 'globalThis.campaign = campaign; })();', context);
  return { window, document, links, calls, consent, campaign: context.campaign };
}

test('removes organic referral tags before analytics and ignores saved attribution', () => {
  assert.ok(source.indexOf('<script src="/assets/search-entry.js"></script>') < source.indexOf(metrika));
  for (const referrer of [
    'https://yandex.ru/', 'https://ya.ru/search/?text=rentos', 'https://www.google.ru/',
    'https://www.bing.com/', 'https://search.brave.com/search?q=rentos',
    'android-app://com.google.android.googlequicksearchbox',
  ]) {
    const checked = visit({ referrer, savedRef: 'plentyclub', query: '?ref=plentyclub&utm_source=search#pricing' });
    assert.equal(checked.window.location.href, 'https://rentos.online/?utm_source=search#pricing', referrer);
    assert.equal(checked.campaign, null, referrer);
    assert.ok(checked.links.every(link => !new URL(link.href).searchParams.has('ref')));
    assert.equal(new URL(checked.links[0].href).searchParams.get('tariff'), 'monthly_2');
    assert.equal(checked.calls.length, 0);
    assert.equal(checked.consent.length, 0);
    assert.equal(checked.document.cookie, 'rentos_ref=plentyclub');
  }
});

test('a clean organic landing does not pass through a previously saved referral', () => {
  const checked = visit({ referrer: 'https://yandex.ru/', query: '', savedRef: 'plentyclub' });
  assert.equal(checked.campaign, null);
  assert.equal(checked.calls.length, 0);
  assert.ok(checked.links.every(link => !new URL(link.href).searchParams.has('ref')));
});

test('retains existing referral tracking for QR codes and direct partner referrals', () => {
  for (const referrer of ['', 'https://partner.example/', 'https://yandex.ru/support/webmaster/', 'https://www.google.ru.example/']) {
    const checked = visit({ referrer });
    assert.equal(checked.window.location.searchParams.get('ref'), 'plentyclub');
    assert.equal(checked.campaign, 'plentyclub');
    assert.ok(checked.links.every(link => new URL(link.href).searchParams.get('ref') === 'plentyclub'));
    assert.deepEqual(checked.calls, [{ url: 'https://api.rentos.online/api/ref/hit', body: { ref: 'plentyclub' } }]);
    assert.equal(checked.document.cookie, '');
    checked.consent[0]();
    assert.match(checked.document.cookie, /rentos_ref=plentyclub/);
  }
});

test('a visit from search stays organic from the feature page to the callback form', () => {
  const session = new Map();
  const search = visit({ referrer: 'https://yandex.ru/', page: '/samozaselenie/', query: '', session });
  assert.equal(search.campaign, null);
  const callback = visit({ referrer: search.window.location.href, savedRef: 'plentyclub', query: '#contact', session });
  assert.equal(callback.campaign, null);
  assert.equal(callback.calls.length, 0);
  assert.equal(callback.window.location.hash, '#contact');
  const qr = visit({ referrer: '', session });
  assert.equal(qr.campaign, 'plentyclub');
  assert.equal(qr.calls.length, 1);
});
