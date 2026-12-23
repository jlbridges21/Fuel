import UIKit

/// The brand colors from src/app/globals.css that native screens need.
enum Brand {
    static func dynamic(_ light: UInt32, _ dark: UInt32) -> UIColor {
        UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? dark : light) }
    }

    static let primary = dynamic(0x0066F5, 0x3FB0FF)
    static let background = dynamic(0xF7F9FC, 0x0B0F1A)
    static let subtle = dynamic(0x64748B, 0x94A3B8)
    static let hero = dynamic(0x0066F5, 0x0B45C4)
    static let gradient = [UIColor(hex: 0x0A9BFF), UIColor(hex: 0x0066F5), UIColor(hex: 0x0B2C96)]
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}
