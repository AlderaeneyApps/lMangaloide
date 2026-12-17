import Capacitor
import Foundation

/// The comic library on iOS: comic archives in the app's Documents folder, which the
/// Files app shows as "On My iPhone › lMangaloide" (see UIFileSharingEnabled in Info.plist).
@objc(ComicLibraryPlugin)
public class ComicLibraryPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ComicLibraryPlugin"
    public let jsName = "ComicLibrary"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pickFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listComics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getArchiveUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openComic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "closeComic", returnType: CAPPluginReturnPromise)
    ]
    private let library = ComicLibrary()
    private lazy var reader = ComicReader(library: library)

    override public func load() {
        // Pages left from a comic that was open when the app was last closed.
        reader.close(nil)
    }

    /// iOS has no folder to choose: the library is the app's own folder.
    @objc func pickFolder(_ call: CAPPluginCall) {
        call.unavailable("On iOS the library is the app's folder in the Files app.")
    }

    @objc func listComics(_ call: CAPPluginCall) {
        do {
            let comics = try library.listComics()
            call.resolve(["comics": comics.map { $0.toJSObject() }])
        } catch {
            call.reject("Could not list the comics: \(error.localizedDescription)", "LIST_FAILED", error)
        }
    }

    @objc func getArchiveUrl(_ call: CAPPluginCall) {
        guard let location = call.getString("location") else {
            call.reject("location is required", "INVALID_ARGUMENT")
            return
        }
        do {
            let url = try library.resolve(location)
            let values = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            guard values.isRegularFile == true, values.isSymbolicLink != true else {
                call.reject("Expected a comic file", "INVALID_ARGUMENT")
                return
            }
            call.resolve(["url": url.absoluteString])
        } catch {
            call.reject("Could not access the archive", "READ_FAILED", error)
        }
    }

    @objc func getCover(_ call: CAPPluginCall) {
        guard let location = call.getString("location") else {
            call.reject("location is required", "INVALID_ARGUMENT")
            return
        }
        let maxWidth = CGFloat(call.getInt("maxWidth") ?? 400)
        do {
            let image = try library.cover(of: location, maxWidth: maxWidth)
            call.resolve(["image": image ?? NSNull()])
        } catch ComicLibraryError.damaged(let reason) {
            call.reject("The comic is damaged: \(reason)", "DAMAGED")
        } catch {
            call.reject("Could not read the comic: \(error.localizedDescription)", "READ_FAILED", error)
        }
    }

    @objc func openComic(_ call: CAPPluginCall) {
        guard let location = call.getString("location") else {
            call.reject("location is required", "INVALID_ARGUMENT")
            return
        }
        do {
            call.resolve(["pageCount": try reader.open(location)])
        } catch {
            call.reject("Could not open the comic: \(error.localizedDescription)", "READ_FAILED", error)
        }
    }

    @objc func getPage(_ call: CAPPluginCall) {
        guard let location = call.getString("location"), let index = call.getInt("index") else {
            call.reject("location and index are required", "INVALID_ARGUMENT")
            return
        }
        do {
            call.resolve(["path": try reader.page(location, index: index)])
        } catch let error as ComicReaderError {
            call.reject(error.localizedDescription, "INVALID_ARGUMENT", error)
        } catch {
            call.reject("Could not read the page: \(error.localizedDescription)", "READ_FAILED", error)
        }
    }

    @objc func closeComic(_ call: CAPPluginCall) {
        reader.close(call.getString("location"))
        call.resolve()
    }
}
