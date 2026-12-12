package com.alderaeney.lmangaloide.comiclibrary;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.zip.CRC32;
import java.util.zip.ZipException;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;

class ComicLibrary {

    static class ComicFile {

        final String name;
        /** The document's content:// URI. */
        final String location;
        /** Path from the library folder, e.g. "Series/Vol 1.cbz". */
        final String relativePath;
        /** The file's size and date: changes when the file is replaced. */
        final String version;

        ComicFile(String name, String location, String relativePath, String version) {
            this.name = name;
            this.location = location;
            this.relativePath = relativePath;
            this.version = version;
        }
    }

    /** The file could be read, but it isn't a zip or its first page can't be decompressed. */
    static class DamagedException extends IOException {

        DamagedException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private static class Child {

        final String id;
        final String name;
        final boolean isFolder;
        final String version;

        Child(String id, String name, boolean isFolder, String version) {
            this.id = id;
            this.name = name;
            this.isFolder = isFolder;
            this.version = version;
        }
    }

    private static final String[] PAGE_EXTENSIONS = { ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp" };

    private final ContentResolver resolver;

    ComicLibrary(Context context) {
        this.resolver = context.getContentResolver();
    }

    /** Keeps read access to the folder across restarts, and gives up access to any folder chosen before. */
    void keepAccess(Uri folder) {
        resolver.takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        for (UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (!permission.getUri().equals(folder)) {
                resolver.releasePersistableUriPermission(permission.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
        }
    }

    String folderName(Uri folder) {
        Uri document = DocumentsContract.buildDocumentUriUsingTree(folder, DocumentsContract.getTreeDocumentId(folder));
        try (Cursor cursor = resolver.query(document, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                return cursor.getString(0);
            }
        }
        return folder.getLastPathSegment();
    }

    /** Every .cbz under the folder, depth first, each folder in natural name order. */
    List<ComicFile> listComics(Uri folder) {
        List<ComicFile> comics = new ArrayList<>();
        collect(folder, DocumentsContract.getTreeDocumentId(folder), "", comics);
        return comics;
    }

    /**
     * The archive's first page as a JPEG data URL at most maxWidth wide, or null if it has no image.
     * Throws DamagedException if the file itself is at fault, rather than access to it.
     */
    String cover(Uri comic, int maxWidth) throws IOException {
        try (
            ParcelFileDescriptor descriptor = resolver.openFileDescriptor(comic, "r");
            FileInputStream input = new FileInputStream(descriptor.getFileDescriptor());
            FileChannel channel = input.getChannel()
        ) {
            byte[] page = firstPage(channel);
            return page == null ? null : thumbnail(page, maxWidth);
        }
    }

    private static byte[] firstPage(FileChannel channel) throws IOException {
        try (ZipFile zip = ZipFile.builder().setSeekableByteChannel(channel).get()) {
            ZipArchiveEntry first = null;
            for (Enumeration<ZipArchiveEntry> entries = zip.getEntries(); entries.hasMoreElements(); ) {
                ZipArchiveEntry entry = entries.nextElement();
                if (!entry.isDirectory() && isPage(entry.getName()) &&
                    (first == null || NaturalOrder.compare(entry.getName(), first.getName()) < 0)) {
                    first = entry;
                }
            }
            if (first == null) {
                return null;
            }
            byte[] bytes;
            try (InputStream page = zip.getInputStream(first)) {
                bytes = page.readAllBytes();
            }
            CRC32 checksum = new CRC32();
            checksum.update(bytes);
            if (checksum.getValue() != first.getCrc()) {
                throw new ZipException("the first page doesn't match its checksum");
            }
            return bytes;
        } catch (IOException | RuntimeException e) {
            if (isDamage(e)) {
                throw new DamagedException(e.getMessage(), e);
            }
            throw e;
        }
    }

    /** Whether the error is about the zip's contents. Any other may be temporary, e.g. storage that was removed. */
    private static boolean isDamage(Throwable error) {
        if (error instanceof IllegalArgumentException) {
            return true; // How impossible sizes and offsets are reported.
        }
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof ZipException || cause instanceof EOFException) {
                return true;
            }
        }
        return false;
    }

    private void collect(Uri tree, String folderId, String relativePath, List<ComicFile> comics) {
        List<Child> children = new ArrayList<>();
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folderId);
        String[] columns = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED };
        try (Cursor cursor = resolver.query(childrenUri, columns, null, null, null)) {
            while (cursor != null && cursor.moveToNext()) {
                String name = cursor.getString(1);
                if (name == null || name.startsWith(".")) {
                    continue;
                }
                // Either is 0 if the folder's provider doesn't know it.
                String version = cursor.getLong(3) + "-" + cursor.getLong(4);
                children.add(new Child(cursor.getString(0), name, Document.MIME_TYPE_DIR.equals(cursor.getString(2)), version));
            }
        }
        Collections.sort(children, (a, b) -> NaturalOrder.compare(a.name, b.name));

        for (Child child : children) {
            String childPath = relativePath.isEmpty() ? child.name : relativePath + "/" + child.name;
            if (child.isFolder) {
                collect(tree, child.id, childPath, comics);
            } else if (child.name.toLowerCase(Locale.ROOT).endsWith(".cbz")) {
                Uri document = DocumentsContract.buildDocumentUriUsingTree(tree, child.id);
                comics.add(new ComicFile(child.name, document.toString(), childPath, child.version));
            }
        }
    }

    static boolean isPage(String path) {
        String name = path.substring(path.lastIndexOf('/') + 1);
        // macOS adds __MACOSX/ and ._ resource forks to zips; they aren't pages.
        if (path.startsWith("__MACOSX/") || name.startsWith(".")) {
            return false;
        }
        String lower = name.toLowerCase(Locale.ROOT);
        for (String extension : PAGE_EXTENSIONS) {
            if (lower.endsWith(extension)) {
                return true;
            }
        }
        return false;
    }

    private static String thumbnail(byte[] bytes, int maxWidth) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0) {
            return null;
        }

        // Decode at the smallest power-of-two size still at least maxWidth wide, to save memory.
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        while (bounds.outWidth / (options.inSampleSize * 2) >= maxWidth) {
            options.inSampleSize *= 2;
        }
        Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (bitmap == null) {
            return null;
        }
        if (bitmap.getWidth() > maxWidth) {
            int height = Math.round((float) bitmap.getHeight() * maxWidth / bitmap.getWidth());
            Bitmap scaled = Bitmap.createScaledBitmap(bitmap, maxWidth, height, true);
            bitmap.recycle();
            bitmap = scaled;
        }

        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.JPEG, 80, jpeg);
        bitmap.recycle();
        return "data:image/jpeg;base64," + Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP);
    }
}
