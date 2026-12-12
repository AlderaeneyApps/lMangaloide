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
        .target(
            name: "ComicLibraryPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios"),
                .product(name: "ZIPFoundation", package: "ZIPFoundation")
            ],
            path: "ios/Sources/ComicLibraryPlugin")
    ]
)
