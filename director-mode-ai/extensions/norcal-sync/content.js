// When the captain opens an availability page herself, sync it right away (no waiting for the hour).
if (/availab/i.test(location.href) || /Player Availability/i.test(document.title)) {
  chrome.runtime.sendMessage({ type: 'page', url: location.href, html: document.documentElement.outerHTML });
}
