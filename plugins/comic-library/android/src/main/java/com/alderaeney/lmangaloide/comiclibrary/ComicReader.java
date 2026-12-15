package com.alderaeney.lmangaloide.comiclibrary;

import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.UUID;

/**
 * The comic being read. Its pages are copied, one at a time as they are asked
 * for, out of the archive into the app's cache, where the WebView can load them
 * as files. One comic is open at a time; closing it deletes its pages.
 */
class ComicReader {

    private record Session(String location, ComicArchive archive, File folder) {}

    private final ContentResolver resolver;
    private final File root;
    private Session session;

    ComicReader(Context context) {
        this.resolver = context.getContentResolver();
        this.root = new File(context.getCacheDir(), "reader");
    }

    /** Opens the comic (if it isn't open already) and returns its number of pages. */
    synchronized int open(String location) throws IOException {
        return session(location).archive.pages.size();
    }

    /** The absolute path of the page's image file, copying it out of the archive the first time. */
    synchronized String page(String location, int index) throws IOException {
        Session current = session(location);
        if (index < 0 || index >= current.archive.pages.size()) {
            throw new IndexOutOfBoundsException("No page " + index + " in a comic of " + current.archive.pages.size());
        }
        ComicArchive.Page entry = current.archive.pages.get(index);
        File file = new File(current.folder, index + extension(entry.name()));
        if (!file.exists()) {
            File partial = new File(current.folder, index + ".part");
            try (OutputStream out = new FileOutputStream(partial)) {
                entry.extract().writeTo(out);
            }
            if (!partial.renameTo(file)) {
                throw new IOException("Could not save page " + index);
            }
        }
        return file.getAbsolutePath();
    }

    /** Closes the comic at `location` (any comic when null) and deletes its pages. */
    synchronized void close(String location) {
        if (session != null && (location == null || session.location.equals(location))) {
            closeQuietly(session);
            session = null;
        }
        if (session == null) {
            deleteRecursively(root);
        }
    }

    private Session session(String location) throws IOException {
        if (session != null && session.location.equals(location)) {
            return session;
        }
        close(null);

        File folder = new File(root, UUID.randomUUID().toString());
        if (!folder.mkdirs()) {
            throw new IOException("Could not create " + folder);
        }
        session = new Session(location, new ComicArchive(resolver, Uri.parse(location)), folder);
        return session;
    }

    /** The page's own extension, so the WebView knows how to show it. Never a path from the archive. */
    private static String extension(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        int dot = lower.lastIndexOf('.');
        String extension = dot >= 0 ? lower.substring(dot) : "";
        return extension.matches("\\.[a-z0-9]{1,5}") ? extension : ".img";
    }

    private static void closeQuietly(Session session) {
        try {
            session.archive.close();
        } catch (IOException ignored) {
            // Nothing more to do: the pages are deleted anyway.
        }
    }

    private static void deleteRecursively(File file) {
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteRecursively(child);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }
}
