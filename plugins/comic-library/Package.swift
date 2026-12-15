// swift-tools-version: 5.9
import PackageDescription

// The package and product name must be "ComicLibrary": the Capacitor CLI derives
// it from the npm package name ("comic-library") when it writes CapApp-SPM.
let package = Package(
    name: "ComicLibrary",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "ComicLibrary",
            targets: ["ComicLibraryPlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../ios/App/CapApp-SPM/symlinks/capacitor-ios"),
        .package(url: "https://github.com/weichsel/ZIPFoundation.git", from: "0.9.19")
    ],
    targets: [
        .binaryTarget(
            name: "libarchive",
            url: "https://github.com/matteo-pacini/libarchive-for-swift/releases/download/v1.0.0/libarchive.xcframework.zip",
            checksum: "1db0e56d929358547d3d5cc37646d53bc8c26ff8b54071ed06d2a7eda8f6d416"),
        .target(
            name: "ComicLibraryPlugin",
            dependencies: [
                "libarchive",
                .product(name: "Capacitor", package: "capacitor-ios"),
                .product(name: "ZIPFoundation", package: "ZIPFoundation")
            ],
            path: "ios/Sources/ComicLibraryPlugin")
    ]
)
