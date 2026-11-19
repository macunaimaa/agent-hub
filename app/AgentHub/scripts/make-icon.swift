// Gera o ícone do Agent Hub (PNG 1024x1024) desenhado por código, para ser reproduzível.
// Uso: swift scripts/make-icon.swift <saida.png>
// Depois: scripts/make-icon.sh monta o .icns com iconutil.
//
// Desenho: quadrado arredondado coral (a cor de destaque do app), brilho de vidro no topo e o motivo do hub:
// um nó central com três agentes em volta, ligados por traços, e um pequeno balão de comentário.
import AppKit

let size: CGFloat = 1024
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon-1024.png"

func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: a)
}

let space = CGColorSpace(name: CGColorSpace.sRGB)!
guard let ctx = CGContext(data: nil, width: Int(size), height: Int(size), bitsPerComponent: 8, bytesPerRow: 0,
                          space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
    fatalError("sem contexto")
}

// Grade de ícones do macOS: corpo de 824 pt centrado, raio ~185.
let body = CGRect(x: 100, y: 100, width: 824, height: 824)
let radius: CGFloat = 185
let bodyPath = CGPath(roundedRect: body, cornerWidth: radius, cornerHeight: radius, transform: nil)

// Sombra projetada.
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 28, color: color(60, 20, 10, 0.35))
ctx.addPath(bodyPath)
ctx.setFillColor(color(220, 76, 62))
ctx.fillPath()
ctx.restoreGState()

// Fundo: gradiente coral (claro em cima, mais quente embaixo).
ctx.saveGState()
ctx.addPath(bodyPath)
ctx.clip()
let bg = CGGradient(colorsSpace: space,
                    colors: [color(247, 122, 92), color(222, 76, 62), color(190, 52, 48)] as CFArray,
                    locations: [0, 0.55, 1])!
ctx.drawLinearGradient(bg, start: CGPoint(x: 512, y: 924), end: CGPoint(x: 512, y: 100), options: [])

// Brilho de vidro: elipse clara no terço superior.
let sheen = CGGradient(colorsSpace: space,
                       colors: [color(255, 255, 255, 0.34), color(255, 255, 255, 0)] as CFArray,
                       locations: [0, 1])!
ctx.drawRadialGradient(sheen, startCenter: CGPoint(x: 400, y: 880), startRadius: 0,
                       endCenter: CGPoint(x: 400, y: 880), endRadius: 560, options: [])
ctx.restoreGState()

// Borda interna fina (realce de vidro).
ctx.saveGState()
ctx.addPath(CGPath(roundedRect: body.insetBy(dx: 3, dy: 3), cornerWidth: radius - 3, cornerHeight: radius - 3,
                   transform: nil))
ctx.setStrokeColor(color(255, 255, 255, 0.28))
ctx.setLineWidth(6)
ctx.strokePath()
ctx.restoreGState()

// Motivo do hub.
let center = CGPoint(x: 512, y: 500)
let orbit: CGFloat = 255
let angles: [CGFloat] = [90, 210, 330].map { $0 * .pi / 180 }
let satellites = angles.map { CGPoint(x: center.x + orbit * cos($0), y: center.y + orbit * sin($0)) }

ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -6), blur: 14, color: color(120, 30, 20, 0.30))

// Traços do centro aos agentes.
ctx.setStrokeColor(color(255, 255, 255, 0.9))
ctx.setLineWidth(30)
ctx.setLineCap(.round)
for s in satellites {
    ctx.move(to: center)
    ctx.addLine(to: s)
}
ctx.strokePath()

// Agentes: discos brancos.
for s in satellites {
    ctx.setFillColor(color(255, 255, 255))
    ctx.fillEllipse(in: CGRect(x: s.x - 72, y: s.y - 72, width: 144, height: 144))
}

// Nó central: disco branco maior com miolo coral (o hub).
ctx.setFillColor(color(255, 255, 255))
ctx.fillEllipse(in: CGRect(x: center.x - 150, y: center.y - 150, width: 300, height: 300))
ctx.restoreGState()

ctx.setFillColor(color(222, 76, 62))
ctx.fillEllipse(in: CGRect(x: center.x - 92, y: center.y - 92, width: 184, height: 184))

// Balão de comentário dentro do hub (o que o app adiciona: comentar e perguntar).
ctx.setFillColor(color(255, 255, 255))
let bubble = CGRect(x: center.x - 56, y: center.y - 26, width: 112, height: 76)
ctx.addPath(CGPath(roundedRect: bubble, cornerWidth: 26, cornerHeight: 26, transform: nil))
ctx.fillPath()
ctx.move(to: CGPoint(x: center.x - 30, y: center.y - 24))
ctx.addLine(to: CGPoint(x: center.x - 48, y: center.y - 58))
ctx.addLine(to: CGPoint(x: center.x - 2, y: center.y - 24))
ctx.closePath()
ctx.fillPath()

// Ponto de "não lido" no agente de cima: o sinal que o app usa para resposta nova.
let top = satellites[0]
ctx.setFillColor(color(222, 76, 62))
ctx.fillEllipse(in: CGRect(x: top.x - 30, y: top.y - 30, width: 60, height: 60))

guard let image = ctx.makeImage() else { fatalError("sem imagem") }
let rep = NSBitmapImageRep(cgImage: image)
guard let png = rep.representation(using: .png, properties: [:]) else { fatalError("sem png") }
try png.write(to: URL(fileURLWithPath: out))
print(out)
