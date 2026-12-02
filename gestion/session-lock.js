// Le verrouillage multi-appareil est désactivé : le même compte peut se connecter
// sur plusieurs téléphones ou ordinateurs. Cette fonction reste pour compatibilité
// avec l’initialisation existante de l’application.
function installSessionLock(client, messageElement) {
  window.releaseDeviceSession = async () => null;
}
