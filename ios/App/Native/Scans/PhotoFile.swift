import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Makes a photo small enough to send quickly, and nothing but a photo: no location, date or camera details.
enum PhotoFile {
    static func prepare(_ data: Data, maxPixels: Int, maxBytes: Int) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        for (pixels, quality) in [(maxPixels, 0.8), (maxPixels, 0.65), (maxPixels * 3 / 4, 0.65), (maxPixels / 2, 0.6)] {
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true, // turns it upright, since the orientation tag goes too
                kCGImageSourceShouldCacheImmediately: true,
                kCGImageSourceThumbnailMaxPixelSize: pixels,
            ]
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
            let out = NSMutableData()
            guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
            CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
            guard CGImageDestinationFinalize(dest) else { return nil }
            if out.length <= maxBytes { return out as Data }
        }
        return nil
    }

    static func food(_ data: Data, count: Int) -> Data? { prepare(data, maxPixels: 1600, maxBytes: 4_000_000 / max(count, 4)) }
    static func label(_ data: Data) -> Data? { prepare(data, maxPixels: 2200, maxBytes: 2_500_000) }
}
