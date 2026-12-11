var rentosSearchEntry = (function () {
  var entry = new URL(window.location.href);
  var source;
  try { source = new URL(document.referrer); } catch (error) {}

  var fromSearch = false;
  if (source) {
    var searchApp = source.protocol === 'android-app:' &&
      /^(?:com\.google\.android\.googlequicksearchbox|ru\.yandex\.searchplugin)$/.test(source.hostname);
    var searchWebsite = /^https?:$/.test(source.protocol) &&
      /^(?:(?:www|m)\.)?(?:ya\.ru|yandex\.(?:ru|com|by|kz|uz|com\.tr)|google\.(?:com(?:\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2,3})|bing\.com|duckduckgo\.com|search\.yahoo\.com|search\.brave\.com|go\.mail\.ru|search\.mail\.ru)$/i.test(source.hostname) &&
      (source.pathname === '/' || /^\/(?:search|yandsearch|clck|url)(?:\/|$)/i.test(source.pathname));
    fromSearch = searchApp || searchWebsite;
  }

  // Keep the search origin when a product page opens the callback form on the homepage.
  var searchVisitKey = 'rentos_search_visit';
  try {
    if (fromSearch) {
      sessionStorage.setItem(searchVisitKey, '1');
    } else if (source && source.origin === entry.origin && !entry.searchParams.has('ref')) {
      fromSearch = sessionStorage.getItem(searchVisitKey) === '1';
    } else {
      sessionStorage.removeItem(searchVisitKey);
    }
  } catch (error) {}

  if (fromSearch && entry.searchParams.has('ref')) {
    entry.searchParams.delete('ref');
    try { window.history.replaceState(window.history.state, '', entry.href); } catch (error) {}
  }
  return fromSearch;
})();
