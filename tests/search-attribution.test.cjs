const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(process.env.RENTOS_LANDING_HTML || path.join(__dirname, '../index.html'), 'utf8');
const scripts = Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g), match => match[1]);
const entry = scripts.find(script => script.includes('var rentosSearchEntry'));
const attribution = scripts.find(script => script.includes('var campaign=rentosSearchEntry'));
const campaignSetup = attribution.slice(0, attribution.indexOf('  var fab='));
const metrika = scripts.find(script => script.includes('function loadMetrika'));

function visit({ referrer, query = '?ref=plentyclub', savedRef, acceptCookies = false }) {
  const calls = [];
  const consent = [];
  const links = [{ href: 'https://app.rentos.online/?tariff=monthly_2' }, { href: 'https://app.rentos.online/login' }];
  const window = {
    location: new URL('https://rentos.online/' + query),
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
    window, document, URL, URLSearchParams, localStorage: { getItem: () => acceptCookies ? '1' : null },
    fetch(url, { body }) { calls.push({ url, body: JSON.parse(body) }); return Promise.resolve(); },
  });
  vm.runInContext(entry + campaignSetup + 'globalThis.campaign = campaign; })();', context);
  return { window, document, links, calls, consent, campaign: context.campaign };
}

test('removes organic referral tags before analytics and ignores saved attribution', () => {
  assert.ok(scripts.indexOf(entry) < scripts.indexOf(metrika));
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

test('untagged social and search entries propagate a channel without old partner attribution', () => {
  for (const [referrer, via] of [['https://away.vk.ru/','vk'],['https://l.instagram.com/','instagram'],['https://www.google.com/','google'],['https://yandex.ru/','yandex'],['https://t.me/','telegram']]) {
    const visitData=visit({referrer,query:'',savedRef:'plentyclub'});
    assert.equal(visitData.campaign,null);
    assert.ok(visitData.links.every(a=>new URL(a.href).searchParams.get('via')===via));
    assert.equal(visitData.calls.length,0);
  }
});
test('Instagram profile link accepts a trailing dot only for the known campaign', () => {
  const result=visit({referrer:'https://l.instagram.com/',query:'?ref=viksik_sever.&utm_source=ig&utm_content=link_in_bio&fbclid=private'});
  assert.equal(result.campaign,'viksik_sever');
  assert.ok(result.links.every(a=>new URL(a.href).searchParams.get('via')==='instagram_bio' && !a.href.includes('private')));
  assert.equal(visit({referrer:'',query:'?ref=plentyclub.'}).campaign,null);
});
