import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.alderaeney.lMangaloide',
  appName: 'lMangaloide',
  webDir: 'www',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/CapacitorDatabase',
      // The passphrase stays in this device's Keychain, so a database restored
      // from a backup on another device could not be opened: keep it out of backups.
      iosExcludeFromBackup: true,
      iosIsEncryption: true,
      iosKeychainPrefix: 'com.alderaeney.lMangaloide',
      // The plugin's own biometrics stay off: they are fixed when the app is built,
      // ask only once per launch and, on iOS, don't stop the database from opening.
      // AppLockService asks instead, when the user turns it on in Settings.
      iosBiometric: {
        biometricAuth: false,
        biometricTitle: 'Unlock lMangaloide',
      },
      // Android backups are turned off in AndroidManifest.xml for the same reason.
      androidIsEncryption: true,
      androidBiometric: {
        biometricAuth: false,
        biometricTitle: 'Unlock lMangaloide',
        biometricSubTitle: 'Use your biometrics to open your library',
      },
    },
  },
};

export default config;
