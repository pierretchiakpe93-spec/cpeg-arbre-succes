import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

const REPOSITORY = 'pierretchiakpe93-spec/cpeg-arbre-succes';
const FALLBACK_APK_URL = 'https://pierretchiakpe93-spec.github.io/cpeg-arbre-succes/gestion/application.apk';
const APP_VERSION = Number(__APP_VERSION__ || 0);

async function fetchLatestApkRelease() {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Vérification impossible (HTTP ${response.status}).`);

  const release = await response.json();
  const match = String(release.tag_name || '').match(/^android-(\d+)$/);
  const asset = (release.assets || []).find((item) => item.name === 'app-release.apk');
  if (!match || !asset?.browser_download_url) {
    throw new Error('Aucun APK récent publié.');
  }
  return {
    version: Number(match[1]),
    url: asset.browser_download_url,
  };
}

function showUpdateNotice(version) {
  if (document.getElementById('appUpdateNotice')) return;
  const notice = document.createElement('aside');
  notice.id = 'appUpdateNotice';
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'position:fixed;z-index:100000;left:14px;right:14px;top:14px;max-width:560px;margin:0 auto;padding:16px 18px;border-radius:16px;background:#123c88;color:#fff;box-shadow:0 12px 38px rgba(0,0,0,.28);font:14px/1.45 system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:space-between';
  notice.innerHTML = '<span><strong>Nouvelle version disponible</strong><br>La version ' + version + ' de l’application est prête.</span><span style="display:flex;gap:8px;align-items:center;flex-shrink:0"><button type="button" id="appUpdateNow" style="border:0;border-radius:10px;background:#fff;color:#123c88;padding:10px 12px;font-weight:700">Mettre à jour</button><button type="button" id="appUpdateLater" aria-label="Fermer" style="border:0;background:transparent;color:#fff;font-size:22px;padding:2px 6px">×</button></span>';
  document.body.appendChild(notice);
  document.getElementById('appUpdateNow').onclick = (event) => window.openLatestApk(event);
  document.getElementById('appUpdateLater').onclick = () => notice.remove();
}

window.openLatestApk = async (event) => {
  event?.preventDefault();
  let url = FALLBACK_APK_URL + '?update=' + Date.now();
  try {
    const release = await fetchLatestApkRelease();
    url = release.url;
  } catch (error) {
    console.warn('Impossible de récupérer le dernier APK publié :', error);
  }

  try {
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url });
      return;
    }
  } catch (error) {
    console.warn('Ouverture du navigateur de mise à jour impossible :', error);
  }
  window.location.assign(url);
};

async function checkForAppUpdate() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const release = await fetchLatestApkRelease();
    if (release.version > APP_VERSION) showUpdateNotice(release.version);
  } catch (error) {
    console.info('Vérification de mise à jour ignorée :', error);
  }
}

window.addEventListener('load', () => {
  window.setTimeout(checkForAppUpdate, 1800);
});
