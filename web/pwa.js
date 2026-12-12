/* Оболочка для планшета: регистрирует сервис-воркер, чтобы игра открывась без интернета.
   На телефоне/планшете это ещё и даёт «Установить приложение» в меню браузера. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').catch(function () { });
  });
})();
