# comic-library

Local Capacitor plugin with lMangaloide's native code for the comic library.
It is installed from this folder (`"comic-library": "file:plugins/comic-library"`
in the app's package.json), and `npx cap sync` adds it to the iOS and Android projects.
The TypeScript API is in `src/app/native/comic-library.ts`.

| Method | iOS | Android |
| --- | --- | --- |
| `pickFolder()` | not available: the library is the app's folder in the Files app | opens the system folder picker (which can also create a folder) and keeps read access to it |
| `listComics({ folder })` | lists comic archives in the app's Documents folder; `folder` is ignored | lists comic archives in the chosen folder |
| `getCover({ location })` | first page of a comic, as a small JPEG data URL | same |

The plugin scans CBZ and ZIP (ZIP archives) and CBR and RAR (RAR archives),
regardless of extension case. RAR and RAR5 use libarchive on both platforms.
The reader caches pages on demand. Passwords and multi-volume sets are unsupported.

Comics are listed depth first, every folder sorted by name in natural order
(`Vol 2` before `Vol 10`), however deep the subfolders go. The first page is the
image whose path inside the archive comes first in the same order.

`getCover` rejects with code `DAMAGED` when the file can be read but isn't a valid archive,
or its first page can't be decompressed or doesn't match its checksum. Any other
error (`READ_FAILED`) may be temporary. Each listed comic has a `version`, made of
its size and date, which changes when the file is replaced.

A comic's `location` is what `getCover` (and later the reader) takes back:
a `content://` document URI on Android, and a path relative to Documents on iOS,
because the absolute path of an iOS app's container changes between installs.
