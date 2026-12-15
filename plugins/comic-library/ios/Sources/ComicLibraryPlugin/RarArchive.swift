import Darwin
import Foundation
import libarchive

/// RAR headers are sequential. Keep their original positions when sorting by page name.
final class RarArchive {
    struct Page {
        let path: String
        let header: Int
    }

    private let file: FileHandle
    private var archive: OpaquePointer?
    private var nextHeader = 0
    private(set) var pages: [Page] = []

    init(url: URL) throws {
        file = try FileHandle(forReadingFrom: url)
        try start()
        while let entry = try next() {
            guard archive_entry_filetype(entry) == mode_t(S_IFREG),
                  let name = archive_entry_pathname_utf8(entry) ?? archive_entry_pathname(entry) else {
                continue
            }
            let path = String(cString: name).replacingOccurrences(of: "\\", with: "/")
            if ComicLibrary.isPage(path) {
                pages.append(Page(path: path, header: nextHeader - 1))
            }
        }
        pages.sort { $0.path.localizedStandardCompare($1.path) == .orderedAscending }
    }

    deinit {
        if let archive { archive_read_free(archive) }
        try? file.close()
    }

    private func start() throws {
        if let previous = archive {
            archive_read_free(previous)
            archive = nil
        }
        try file.seek(toOffset: 0)
        guard let handle = archive_read_new() else {
            throw CocoaError(.fileReadUnknown)
        }
        archive = handle
        guard archive_read_support_format_rar(handle) == ARCHIVE_OK,
              archive_read_support_format_rar5(handle) == ARCHIVE_OK,
              archive_read_open_fd(handle, file.fileDescriptor, 65536) == ARCHIVE_OK else {
            throw failure()
        }
        nextHeader = 0
    }

    private func failure() -> ComicLibraryError {
        let reason = archive_error_string(archive).map { String(cString: $0) }
        return .damaged(reason ?? "Cannot read RAR archive")
    }

    private func next() throws -> OpaquePointer? {
        var entry: OpaquePointer?
        let result = archive_read_next_header(archive, &entry)
        if result == ARCHIVE_EOF { return nil }
        guard result == ARCHIVE_OK, let entry else { throw failure() }
        nextHeader += 1
        return entry
    }

    /// Keep the cursor between consecutive pages. Only rewind for an uncached earlier page.
    func extract(_ page: Page, consume: (Data) throws -> Void) throws {
        do {
            if page.header < nextHeader { try start() }
            while nextHeader <= page.header {
                guard try next() != nil else { throw failure() }
            }
            var buffer = [UInt8](repeating: 0, count: 65536)
            while true {
                let count = buffer.withUnsafeMutableBytes { archive_read_data(archive, $0.baseAddress, $0.count) }
                guard count >= 0 else { throw failure() }
                if count == 0 { return }
                try consume(Data(buffer.prefix(count)))
            }
        } catch {
            nextHeader = .max
            throw error
        }
    }
}
