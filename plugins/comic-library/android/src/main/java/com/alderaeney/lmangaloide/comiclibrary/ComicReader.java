package com.alderaeney.lmangaloide.comiclibrary;

import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;

/**
 * The comic being read. Its pages are copied, one at a time as they are asked
 * for, out of the archive into the app's cache, where the WebView can load them
 * as files. One comic is open at a time; closing it deletes its pages.
 */
class ComicReader {

    private static class Session {

        final String location;
        final ParcelFileDescriptor descriptor;
        final FileInputStream input;
        final FileChannel channel;
        final ZipFile zip;
        final List<ZipArchiveEntry> pages;
        /** A new folder for every opening, so the WebView never shows a page cached from another comic. */
        final File folder;

        Session(String location, ParcelFileDescriptor descriptor, FileInputStream input, FileChannel channel,
                ZipFile zip, List<ZipArchiveEntry> pages, File folder) {
            this.location = location;
            this.descriptor = descriptor;
            this.input = input;
            this.channel = channel;
            this.zip = zip;
            this.pages = pages;
            this.folder = folder;
        }
    }

    private final ContentResolver resolver;
    private final File root;
    private Session session;

    ComicReader(Context context) {
        this.resolver = context.getContentResolver();
        this.root = new File(context.getCacheDir(), "reader");
    }

    /** Opens the comic (if it isn't open already) and returns its number of pages. */
    synchronized int open(String location) throws IOException {
        return session(location).pages.size();
    }

    /** The absolute path of the page's image file, copying it out of the archive the first time. */
    synchronized String page(String location, int index) throws IOException {
        Session current = session(location);
        if (index < 0 || index >= current.pages.size()) {
            throw new IndexOutOfBoundsException("No page " + index + " in a comic of " + current.pages.size());
        }
        ZipArchiveEntry entry = current.pages.get(index);
        File file = new File(current.folder, index + extension(entry.getName()));
        if (!file.exists()) {
            File partial = new File(current.folder, index + ".part");
            try (InputStream in = current.zip.getInputStream(entry); OutputStream out = new FileOutputStream(partial)) {
                byte[] buffer = new byte[64 * 1024];
                for (int read; (read = in.read(buffer)) != -1; ) {
                    out.write(buffer, 0, read);
                }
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

        ParcelFileDescriptor descriptor = resolver.openFileDescriptor(Uri.parse(location), "r");
        if (descriptor == null) {
            throw new IOException("Could not open " + location);
        }
        FileInputStream input = new FileInputStream(descriptor.getFileDescriptor());
        FileChannel channel = input.getChannel();
        try {
            ZipFile zip = ZipFile.builder().setSeekableByteChannel(channel).get();
            List<ZipArchiveEntry> pages = new ArrayList<>();
            for (Enumeration<ZipArchiveEntry> entries = zip.getEntries(); entries.hasMoreElements(); ) {
                ZipArchiveEntry entry = entries.nextElement();
                if (!entry.isDirectory() && ComicLibrary.isPage(entry.getName())) {
                    pages.add(entry);
                }
            }
            Collections.sort(pages, (a, b) -> NaturalOrder.compare(a.getName(), b.getName()));
            File folder = new File(root, UUID.randomUUID().toString());
            if (!folder.mkdirs()) {
                zip.close();
                throw new IOException("Could not create " + folder);
            }
            session = new Session(location, descriptor, input, channel, zip, pages, folder);
            return session;
        } catch (IOException | RuntimeException e) {
            channel.close();
            input.close();
            descriptor.close();
            throw e;
        }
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
            session.zip.close();
            session.channel.close();
            session.input.close();
            session.descriptor.close();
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
