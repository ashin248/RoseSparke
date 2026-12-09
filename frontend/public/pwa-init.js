// Early capture of PWA beforeinstallprompt so the Download button is always ready
window.__deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault();
  window.__deferredInstallPrompt = e;
  window.dispatchEvent(new CustomEvent("rosesparke:installprompt", { detail: e }));
});
window.addEventListener("appinstalled", function () {
  window.__deferredInstallPrompt = null;
  window.dispatchEvent(new CustomEvent("rosesparke:appinstalled"));
});

// Register minimal network-first PWA service worker for standalone mobile installation
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch(function () {});
  });
}
