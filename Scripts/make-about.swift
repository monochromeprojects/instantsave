// Scales the About pictures (assets/about) to the exact pixels the window shows at 2x. Run: swift Scripts/make-about.swift
import AppKit

for (source, name, width) in [("(nt) Banner", "AboutBanner", 640), ("Monochrome Banner", "AboutMonochrome", 640),
                              ("support_me_on_kofi_dark", "AboutKofiDark", 516), ("support_me_on_kofi_light", "AboutKofiLight", 516)] {
    let data = try! Data(contentsOf: URL(fileURLWithPath: "assets/about/\(source).png"))
    let image = NSBitmapImageRep(data: data)!.cgImage!
    let height = Int((Double(image.height) * Double(width) / Double(image.width)).rounded())
    let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    let png = NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
    try! png.write(to: URL(fileURLWithPath: "App/\(name)@2x.png"))
    print(name, width, height)
}
