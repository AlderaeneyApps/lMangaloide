package com.alderaeney.lmangaloide.comiclibrary;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/**
 * The comic library on Android: a folder the user chooses (or creates) with the
 * system picker, read through the Storage Access Framework, so the app needs no
 * storage permission.
 */
@CapacitorPlugin(name = "ComicLibrary")
public class ComicLibraryPlugin extends Plugin {

    private ComicLibrary library;
    private ComicReader reader;

    @Override
    public void load() {
        library = new ComicLibrary(getContext());
        reader = new ComicReader(getContext());
        // Pages left from a comic that was open when the app was last closed.
        reader.close(null);
    }

    /** Opens the system folder picker; its "new folder" button lets the user create the library folder. */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        String current = call.getString("current");
        if (current != null) {
            intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(current));
        }
        startActivityForResult(call, intent, "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("No folder was chosen", "CANCELLED");
            return;
        }
        try {
            Uri folder = data.getData();
            library.keepAccess(folder);
            JSObject ret = new JSObject();
            ret.put("folder", folder.toString());
            ret.put("name", library.folderName(folder));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not keep access to the folder", "ACCESS_FAILED", e);
        }
    }

    @PluginMethod
    public void listComics(PluginCall call) {
        String folder = call.getString("folder");
        if (folder == null) {
            call.reject("folder is required", "INVALID_ARGUMENT");
            return;
        }
        try {
            List<ComicLibrary.ComicFile> comics = library.listComics(Uri.parse(folder));
            JSArray list = new JSArray();
            for (ComicLibrary.ComicFile comic : comics) {
                JSObject item = new JSObject();
                item.put("name", comic.name);
                item.put("location", comic.location);
                item.put("relativePath", comic.relativePath);
                item.put("version", comic.version);
                list.put(item);
            }
            JSObject ret = new JSObject();
            ret.put("comics", list);
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("The app can no longer read this folder; choose it again", "NO_ACCESS", e);
        } catch (Exception e) {
            call.reject("Could not list the comics: " + e.getMessage(), "LIST_FAILED", e);
        }
    }

    /** Grant the receiving app read access to just this document, without copying the archive. */
    @PluginMethod
    public void shareArchive(PluginCall call) {
        String location = call.getString("location");
        if (location == null) {
            call.reject("location is required", "INVALID_ARGUMENT");
            return;
        }
        try {
            Uri document = Uri.parse(location);
            if (!DocumentsContract.isTreeUri(document) || !DocumentsContract.isDocumentUri(getContext(), document)) {
                call.reject("Expected a library document", "INVALID_ARGUMENT");
                return;
            }
            String type = getContext().getContentResolver().getType(document);
            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(type)) {
                call.reject("Cannot share a folder", "INVALID_ARGUMENT");
                return;
            }
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(type != null ? type : "application/octet-stream")
                .putExtra(Intent.EXTRA_STREAM, document)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(null, document));
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not share the archive", "SHARE_FAILED", e);
        }
    }

    @PluginMethod
    public void getCover(PluginCall call) {
        String location = call.getString("location");
        if (location == null) {
            call.reject("location is required", "INVALID_ARGUMENT");
            return;
        }
        int maxWidth = call.getInt("maxWidth", 400);
        try {
            String image = library.cover(Uri.parse(location), maxWidth);
            JSObject ret = new JSObject();
            ret.put("image", image == null ? JSObject.NULL : image);
            call.resolve(ret);
        } catch (ComicLibrary.DamagedException e) {
            call.reject("The comic is damaged: " + e.getMessage(), "DAMAGED", e);
        } catch (Exception e) {
            call.reject("Could not read the comic: " + e.getMessage(), "READ_FAILED", e);
        }
    }

    @PluginMethod
    public void openComic(PluginCall call) {
        String location = call.getString("location");
        if (location == null) {
            call.reject("location is required", "INVALID_ARGUMENT");
            return;
        }
        try {
            JSObject ret = new JSObject();
            ret.put("pageCount", reader.open(location));
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("The app can no longer read this comic; choose the folder again", "NO_ACCESS", e);
        } catch (Exception e) {
            call.reject("Could not open the comic: " + e.getMessage(), "READ_FAILED", e);
        }
    }

    @PluginMethod
    public void getPage(PluginCall call) {
        String location = call.getString("location");
        Integer index = call.getInt("index");
        if (location == null || index == null) {
            call.reject("location and index are required", "INVALID_ARGUMENT");
            return;
        }
        try {
            JSObject ret = new JSObject();
            ret.put("path", reader.page(location, index));
            call.resolve(ret);
        } catch (IndexOutOfBoundsException e) {
            call.reject(e.getMessage(), "INVALID_ARGUMENT", e);
        } catch (Exception e) {
            call.reject("Could not read the page: " + e.getMessage(), "READ_FAILED", e);
        }
    }

    @PluginMethod
    public void closeComic(PluginCall call) {
        reader.close(call.getString("location"));
        call.resolve();
    }
}
