self.addEventListener('push', event => {
  if (!event.data) return;
  const { title, body, url, image } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, icon: '/favicon.svg', ...(image ? { image } : {}), data: { url },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL(event.notification.data.url, self.location.origin);
    if (url.origin !== self.location.origin) return;
    url.searchParams.set('utm_source', 'webpush');
    url.searchParams.set('utm_medium', 'push');
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = windows.find(client => new URL(client.url).pathname === url.pathname);
    if (tab) {
      await tab.focus();
      if (tab.url !== url.href) await tab.navigate(url.href);
    } else {
      await self.clients.openWindow(url.href);
    }
  })());
});
