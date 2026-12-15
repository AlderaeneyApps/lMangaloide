import Foundation
import ZIPFoundation

enum ComicReaderError: LocalizedError {
    case noSuchPage(Int, Int)

    var errorDescription: String? {
        switch self {
        case .noSuchPage(let index, let count):
            return "No page \(index) in a comic of \(count)"
        }
    }
}

/// The comic being read. Its pages are copied, one at a time as they are asked
/// for, out of the archive into the app's caches, where the web view can load
/// them as files. One comic is open at a time; closing it deletes its pages.
final class ComicReader {
    private struct Page {
        let path: String
        let extract: (URL) throws -> Void
    }

    private struct Session {
        let location: String
        let pages: [Page]
        /// A new folder for every opening, so the web view never shows a page cached from another comic.
        let folder: URL
    }

    private let library: ComicLibrary
    private let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("reader", isDirectory: true)
    private var session: Session?
    /// Calls may come from more than one thread; the archive must be read by one at a time.
    private let lock = NSRecursiveLock()

    init(library: ComicLibrary) {
        self.library = library
    }

    /// Opens the comic (if it isn't open already) and returns its number of pages.
    func open(_ location: String) throws -> Int {
        lock.lock()
        defer { lock.unlock() }
        return try session(for: location).pages.count
    }

    /// The path of the page's image file, copying it out of the archive the first time.
    func page(_ location: String, index: Int) throws -> String {
        lock.lock()
        defer { lock.unlock() }
        let current = try session(for: location)
        guard current.pages.indices.contains(index) else {
            throw ComicReaderError.noSuchPage(index, current.pages.count)
        }
        let entry = current.pages[index]
        let file = current.folder.appendingPathComponent("\(index).\(Self.fileExtension(of: entry.path))")
        if !FileManager.default.fileExists(atPath: file.path) {
            let partial = current.folder.appendingPathComponent("\(index).part")
            try? FileManager.default.removeItem(at: partial)
            try entry.extract(partial)
            try FileManager.default.moveItem(at: partial, to: file)
        }
        return file.path
    }

    /// Closes the comic at `location` (any comic when nil) and deletes its pages.
    func close(_ location: String?) {
        lock.lock()
        defer { lock.unlock() }
        if let current = session, location == nil || current.location == location {
            session = nil
        }
        if session == nil {
            try? FileManager.default.removeItem(at: root)
        }
    }

    private func session(for location: String) throws -> Session {
        if let current = session, current.location == location {
            return current
        }
        close(nil)

        let url = try library.resolve(location)
        let pages: [Page]
        if ComicLibrary.isRar(url) {
            let archive = try RarArchive(url: url)
            pages = archive.pages.map { page in
                Page(path: page.path) { target in
                    try Data().write(to: target)
                    let output = try FileHandle(forWritingTo: target)
                    defer { try? output.close() }
                    try archive.extract(page) { try output.write(contentsOf: $0) }
                }
            }
        } else {
            let archive = try Archive(url: url, accessMode: .read)
            pages = archive
                .filter { $0.type == .file && ComicLibrary.isPage($0.path) }
                .sorted { $0.path.localizedStandardCompare($1.path) == .orderedAscending }
                .map { entry in
                    Page(path: entry.path) { target in
                        _ = try archive.extract(entry, to: target, skipCRC32: true)
                    }
                }
        }
        let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let opened = Session(location: location, pages: pages, folder: folder)
        session = opened
        return opened
    }

    /// The page's own extension, so the web view knows how to show it. Never a path from the archive.
    private static func fileExtension(of path: String) -> String {
        let ext = (path as NSString).pathExtension.lowercased()
        return ext.range(of: "^[a-z0-9]{1,5}$", options: .regularExpression) != nil ? ext : "img"
    }
}
