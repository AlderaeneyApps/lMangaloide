package com.alderaeney.lmangaloide.comiclibrary;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.Closeable;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipException;
import me.zhanghai.android.libarchive.Archive;
import me.zhanghai.android.libarchive.ArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;

/** The scanner and reader use the same index, even for opaque content:// URIs. */
final class ComicArchive implements Closeable {
    interface Extract {
        void writeTo(OutputStream output) throws IOException;
    }

    record Page(String name, Extract extract) {}

    final List<Page> pages = new ArrayList<>();
    private final ParcelFileDescriptor descriptor;
    private final FileInputStream input;
    private ZipFile zip;
    private long rar;
    private int nextHeader;

    ComicArchive(ContentResolver resolver, Uri uri) throws IOException {
        descriptor = resolver.openFileDescriptor(uri, "r");
        if (descriptor == null) {
            throw new IOException("Could not open " + uri);
        }
        input = new ParcelFileDescriptor.AutoCloseInputStream(descriptor);
        try {
            FileChannel channel = input.getChannel();
            ByteBuffer signature = ByteBuffer.allocate(4);
            while (signature.hasRemaining() && channel.read(signature) > 0) {
                // A provider can return fewer than four bytes at once.
            }
            channel.position(0);
            if (signature.getInt(0) == 0x52617221) { // Rar!
                indexRar();
            } else {
                indexZip(channel);
            }
            pages.sort((a, b) -> NaturalOrder.compare(a.name(), b.name()));
        } catch (IOException | RuntimeException e) {
            close();
            throw e;
        }
    }

    private void indexZip(FileChannel channel) throws IOException {
        zip = ZipFile.builder().setSeekableByteChannel(channel).get();
        for (Enumeration<ZipArchiveEntry> entries = zip.getEntries(); entries.hasMoreElements(); ) {
            ZipArchiveEntry entry = entries.nextElement();
            if (!entry.isDirectory() && ComicLibrary.isPage(entry.getName())) {
                pages.add(new Page(entry.getName(), out -> {
                    CRC32 checksum = new CRC32();
                    try (InputStream page = zip.getInputStream(entry)) {
                        byte[] buffer = new byte[64 * 1024];
                        for (int n; (n = page.read(buffer)) != -1; ) {
                            checksum.update(buffer, 0, n);
                            out.write(buffer, 0, n);
                        }
                    }
                    if (checksum.getValue() != entry.getCrc()) {
                        throw new ZipException("Page checksum mismatch");
                    }
                }));
            }
        }
    }

    private void indexRar() throws IOException {
        startRar();
        for (long entry; (entry = Archive.readNextHeader(rar)) != 0; ) {
            int header = nextHeader++;
            if (ArchiveEntry.filetype(entry) != ArchiveEntry.AE_IFREG) {
                continue;
            }
            String name = ArchiveEntry.pathnameUtf8(entry);
            if (name == null) {
                byte[] raw = ArchiveEntry.pathname(entry);
                if (raw == null) continue;
                name = new String(raw, StandardCharsets.UTF_8);
            }
            name = name.replace('\\', '/');
            if (ComicLibrary.isPage(name)) {
                pages.add(new Page(name, out -> extractRar(header, out)));
            }
        }
    }

    private void startRar() throws IOException {
        if (rar != 0) {
            long previous = rar;
            rar = 0;
            Archive.readFree(previous);
        }
        input.getChannel().position(0);
        rar = Archive.readNew();
        Archive.readSupportFormatRar(rar);
        Archive.readSupportFormatRar5(rar);
        Archive.readOpenFd(rar, descriptor.getFd(), 64 * 1024);
        nextHeader = 0;
    }

    /** Keep the stream for sequential turns. Rewind for earlier, uncached pages. */
    private void extractRar(int header, OutputStream out) throws IOException {
        try {
            if (header < nextHeader) startRar();
            while (nextHeader <= header) {
                if (Archive.readNextHeader(rar) == 0) {
                    throw new java.io.EOFException("Missing page");
                }
                nextHeader++;
            }
            ByteBuffer buffer = ByteBuffer.allocate(64 * 1024);
            while (true) {
                Archive.readData(rar, buffer);
                if (buffer.position() == 0) break;
                out.write(buffer.array(), 0, buffer.position());
                buffer.clear();
            }
        } catch (IOException e) {
            nextHeader = Integer.MAX_VALUE;
            throw e;
        }
    }

    @Override
    public void close() throws IOException {
        try {
            if (rar != 0) Archive.readFree(rar);
            if (zip != null) zip.close();
        } finally {
            input.close();
        }
    }
}
