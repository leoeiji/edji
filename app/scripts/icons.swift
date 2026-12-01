// Draws the app icons from the Balloon (ADR 0014). Run on a Mac, in app/: swift scripts/icons.swift
import AppKit

let pine = NSColor(srgbRed: 7 / 255, green: 62 / 255, blue: 43 / 255, alpha: 1)
let mint = NSColor(srgbRed: 120 / 255, green: 255 / 255, blue: 155 / 255, alpha: 1)

/// `MOODS.idle` of src/ui/edji/moods.ts, on its 200 x 200 drawing.
let body = CGRect(x: 20, y: 24, width: 160, height: 156)
let eyes = [CGRect(x: 82, y: 78, width: 15, height: 42), CGRect(x: 122, y: 78, width: 15, height: 42)]

func bodyPath() -> CGPath {
    let r: CGFloat = 78, c: CGFloat = 7, b = body
    let p = CGMutablePath()
    p.move(to: CGPoint(x: b.minX, y: b.midY))
    p.addArc(tangent1End: CGPoint(x: b.minX, y: b.minY), tangent2End: CGPoint(x: b.midX, y: b.minY), radius: r)
    p.addArc(tangent1End: CGPoint(x: b.maxX, y: b.minY), tangent2End: CGPoint(x: b.maxX, y: b.midY), radius: r)
    p.addArc(tangent1End: CGPoint(x: b.maxX, y: b.maxY), tangent2End: CGPoint(x: b.midX, y: b.maxY), radius: r)
    p.addArc(tangent1End: CGPoint(x: b.minX, y: b.maxY), tangent2End: CGPoint(x: b.minX, y: b.midY), radius: c)
    p.closeSubpath()
    return p
}

/// `width`: the balloon's, as a fraction of the image. A nil eye color cuts the eyes out.
func draw(_ name: String, size: Int, width: CGFloat, background: NSColor?, bodyColor: NSColor, eyeColor: NSColor?, opaque: Bool = false) {
    let info = opaque ? CGImageAlphaInfo.noneSkipLast : CGImageAlphaInfo.premultipliedLast
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: info.rawValue)!
    let s = CGFloat(size)
    if let background { c.setFillColor(background.cgColor); c.fill(CGRect(x: 0, y: 0, width: s, height: s)) }
    c.translateBy(x: 0, y: s); c.scaleBy(x: 1, y: -1)
    let k = s * width / body.width
    c.translateBy(x: s / 2 - body.midX * k, y: s / 2 - body.midY * k); c.scaleBy(x: k, y: k)
    c.addPath(bodyPath()); c.setFillColor(bodyColor.cgColor); c.fillPath()
    if eyeColor == nil { c.setBlendMode(.clear) }
    c.setFillColor((eyeColor ?? .black).cgColor)
    for e in eyes { c.addPath(CGPath(roundedRect: e, cornerWidth: e.width / 2, cornerHeight: e.width / 2, transform: nil)); c.fillPath() }
    let png = NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
    try! png.write(to: URL(fileURLWithPath: "assets/\(name).png"))
}

// Android crops an adaptive icon to the middle 66 of 108 dp at most.
draw("icon", size: 1024, width: 0.56, background: pine, bodyColor: mint, eyeColor: pine, opaque: true)
draw("android-icon-foreground", size: 512, width: 0.44, background: nil, bodyColor: mint, eyeColor: pine)
draw("android-icon-monochrome", size: 432, width: 0.44, background: nil, bodyColor: .white, eyeColor: nil)
draw("splash-icon", size: 1024, width: 0.6, background: nil, bodyColor: pine, eyeColor: mint)
draw("splash-icon-dark", size: 1024, width: 0.6, background: nil, bodyColor: mint, eyeColor: pine)
draw("favicon", size: 48, width: 0.8, background: pine, bodyColor: mint, eyeColor: pine)
