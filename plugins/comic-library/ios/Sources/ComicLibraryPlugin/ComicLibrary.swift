import Foundation
import UIKit
import ZIPFoundation

struct ComicFile {
    let name: String
    /// Path relative to Documents, e.g. "Series/Vol 1.cbz".
    let location: String
    /// The file's size and date: changes when the file is replaced.
    let version: String

    func toJSObject() -> [String: Any] {
        ["name": name, "location": location, "relativePath": location, "version": version]
    }
}

enum ComicLibraryError: LocalizedError {
    case outsideLibrary(String)
    /// The file could be read, but it isn't a valid archive or its first page can't be decompressed.
    case damaged(String)

    var errorDescription: String? {
        switch self {
        case .outsideLibrary(let location):
            return "\(location) is not inside the library"
        case .damaged(let reason):
            return "The file is damaged: \(reason)"
        }
    }
}

final class ComicLibrary {
    private static let imageExtensions: Set<String> = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "heic"]

    private var documents: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].standardizedFileURL
    }

    /// Every comic under Documents, depth first, each folder in natural name order.
    func listComics() throws -> [ComicFile] {
        var comics: [ComicFile] = []
        try collect(in: documents, relativePath: "", into: &comics)
        return comics
    }

    /// The archive's first page as a JPEG data URL at most `maxWidth` wide, or nil if it has no image.
    /// Throws `ComicLibraryError.damaged` if the file itself is at fault, rather than access to it.
    func cover(of location: String, maxWidth: CGFloat) throws -> String? {
        let url = try resolve(location)
        let data: Data
        if Self.isRar(url) {
            let archive = try RarArchive(url: url)
            guard let first = archive.pages.first else { return nil }
            var bytes = Data()
            try archive.extract(first) { bytes.append($0) }
            data = bytes
        } else {
            guard let bytes = try firstZipPage(url) else { return nil }
            data = bytes
        }
        guard let image = UIImage(data: data) else {
            return nil
        }
        return Self.thumbnail(of: image, maxWidth: maxWidth)
            .jpegData(compressionQuality: 0.8)
            .map { "data:image/jpeg;base64,\($0.base64EncodedString())" }
    }

    static func isRar(_ url: URL) -> Bool {
        ["rar", "cbr"].contains(url.pathExtension.lowercased())
    }

    private func firstZipPage(_ url: URL) throws -> Data? {
        // Archive reports a file it may not open and one that isn't a zip alike, so find out first.
        let file = try FileHandle(forReadingFrom: url)
        let size = try file.seekToEnd()
        try file.close()
        let archive: Archive
        do {
            archive = try Archive(url: url, accessMode: .read)
        } catch {
            throw ComicLibraryError.damaged("\(error)")
        }

        let entries = Array(archive)
        // Reading the list stops at a broken entry. An empty zip is just its 22-byte end record.
        if entries.isEmpty && size > 22 {
            throw ComicLibraryError.damaged("its contents can't be listed")
        }
        let pages = entries.filter { entry in
            entry.type == .file && Self.isPage(entry.path)
        }
        guard let first = pages.min(by: { $0.path.localizedStandardCompare($1.path) == .orderedAscending }) else {
            return nil
        }

        var data = Data()
        do {
            let checksum = try archive.extract(first) { chunk in data.append(chunk) }
            guard checksum == first.checksum else {
                throw ComicLibraryError.damaged("the first page doesn't match its checksum")
            }
        } catch let error as Data.DataError {
            // The disk failed, not the zip.
            throw error
        } catch let error as ComicLibraryError {
            throw error
        } catch {
            throw ComicLibraryError.damaged("\(error)")
        }
        return data
    }

    private func collect(in folder: URL, relativePath: String, into comics: inout [ComicFile]) throws {
        let children = try FileManager.default.contentsOfDirectory(
            at: folder,
            includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ).sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }

        for child in children {
            let name = child.lastPathComponent
            let childPath = relativePath.isEmpty ? name : "\(relativePath)/\(name)"
            let isDirectory = (try? child.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            if isDirectory {
                try collect(in: child, relativePath: childPath, into: &comics)
            } else if ["cbz", "zip", "rar", "cbr"].contains(child.pathExtension.lowercased()) {
                comics.append(ComicFile(name: name, location: childPath, version: Self.version(of: child)))
            }
        }
    }

    private static func version(of file: URL) -> String {
        let values = try? file.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        let modified = Int64((values?.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000)
        return "\(values?.fileSize ?? 0)-\(modified)"
    }

    /// Turns a location back into a file URL, refusing anything outside Documents.
    func resolve(_ location: String) throws -> URL {
        let url = documents.appendingPathComponent(location).standardizedFileURL
        guard url.path.hasPrefix(documents.path + "/") else {
            throw ComicLibraryError.outsideLibrary(location)
        }
        return url
    }

    static func isPage(_ path: String) -> Bool {
        let name = (path as NSString).lastPathComponent
        // macOS adds __MACOSX/ and ._ resource forks to zips; they aren't pages.
        guard !path.hasPrefix("__MACOSX/"), !name.hasPrefix(".") else {
            return false
        }
        return imageExtensions.contains((name as NSString).pathExtension.lowercased())
    }

    private static func thumbnail(of image: UIImage, maxWidth: CGFloat) -> UIImage {
        guard image.size.width > maxWidth else {
            return image
        }
        let size = CGSize(width: maxWidth, height: (image.size.height * maxWidth / image.size.width).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}
