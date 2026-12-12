import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

func fmt(_ v: Double, places: Int = 4) -> String {
  let clean = abs(v) < 1e-12 ? 0.0 : v
  return String(format: "%.\(places)f", clean)
}

func fmtRect(_ r: HoldMenuRect?) -> String {
  guard let r else { return "none" }
  return "\(fmt(r.x)) \(fmt(r.y)) \(fmt(r.width)) \(fmt(r.height))"
}

func runPlacement(_ parts: [Substring]) -> String {
  let nums = parts.dropFirst().compactMap { Double($0) }
  let window = HoldMenuSize(width: nums[0], height: nums[1])
  let safe = HoldMenuInsets(top: nums[2], left: nums[3], bottom: nums[4], right: nums[5])
  let copy = HoldMenuRect(x: nums[6], y: nums[7], width: nums[8], height: nums[9])
  let bar: HoldMenuSize? = (nums[10] >= 0 && nums[11] >= 0) ? HoldMenuSize(width: nums[10], height: nums[11]) : nil
  let actions: HoldMenuSize? = (nums[12] >= 0 && nums[13] >= 0) ? HoldMenuSize(width: nums[12], height: nums[13]) : nil
  let alignRight = nums[14] != 0
  let pixelScale = nums[15]
  let options = HoldMenuLayoutOptions(
    barGap: nums[16], pixelScale: pixelScale, lift: nums[17], maxLift: nums[18], overlap: nums[19] != 0
  )

  let p = HoldMenuLayout.place(
    window: window, safe: safe, copy: copy, bar: bar, actions: actions,
    alignRight: alignRight, options: options
  )
  return [
    p.arrangement.rawValue,
    fmt(p.scale, places: 4),
    fmtRect(p.copy),
    fmtRect(p.bar),
    fmtRect(p.actions),
    fmtRect(p.viewport),
    fmtRect(p.clip),
  ].joined(separator: " | ")
}

func runRow(_ parts: [Substring]) -> String {
  let n = parts.dropFirst().compactMap { Double($0) }
  let row = HoldMenuLayout.row(count: Int(n[0]), room: n[1], cell: n[2], minCell: n[3], inset: n[4], minInset: n[5])
  return "\(row.count) \(fmt(row.pitch)) \(fmt(row.inset))"
}

func runSnap(_ parts: [Substring]) -> String {
  let value = Double(parts[1]) ?? 0
  let scale = Double(parts[2]) ?? 0
  return fmt(holdMenuSnap(value, scale: scale), places: 6)
}

func runSlide(_ line: String) -> String {
  let sections = line.split(separator: "|", omittingEmptySubsequences: false).map {
    $0.trimmingCharacters(in: .whitespaces)
  }
  let head = sections[0].split(separator: " ")
  let start = HoldMenuPoint(x: Double(head[1]) ?? 0, y: Double(head[2]) ?? 0)
  var boxes: [(id: String, rect: HoldMenuRect)] = []
  if !sections[1].isEmpty {
    for raw in sections[1].split(separator: ";") {
      let kv = raw.split(separator: "=", maxSplits: 1)
      let id = String(kv[0])
      let coords = kv[1].split(separator: ",").compactMap { Double($0) }
      boxes.append((id, HoldMenuRect(x: coords[0], y: coords[1], width: coords[2], height: coords[3])))
    }
  }
  func itemAt(_ pt: HoldMenuPoint) -> String? {
    boxes.first(where: { $0.rect.contains(pt) })?.id
  }
  var slide = HoldMenuSlide(start: start)
  var out: [String] = []
  for step in sections[2].split(separator: " ") {
    if step == "C" {
      let res = slide.cancel()
      out.append(res == .stayOpen ? "stayOpen" : "unexpected")
    } else {
      let kind = step.prefix(1)
      let coords = step.dropFirst(2).split(separator: ",").compactMap { Double($0) }
      let pt = HoldMenuPoint(x: coords[0], y: coords[1])
      if kind == "M" {
        let changed = slide.move(to: pt, itemAt: itemAt)
        out.append("\(changed ? "1" : "0"):\(slide.over ?? "none")")
      } else if kind == "E" {
        switch slide.end(at: pt, itemAt: itemAt) {
        case .pick(let id): out.append("pick:\(id)")
        case .stayOpen: out.append("stayOpen")
        }
      }
    }
  }
  return out.joined(separator: " ")
}

func runStretch(_ parts: [Substring]) -> String {
  let cmd = String(parts[1])
  let nums = parts.dropFirst(2).compactMap { Double($0) }
  switch cmd {
  case "band":
    let v = HoldMenuStretch.rubberBand(CGVector(dx: nums[0], dy: nums[1]))
    return "\(fmt(Double(v.dx))) \(fmt(Double(v.dy)))"
  case "pull":
    let s = HoldMenuStretch(
      origin: CGPoint(x: nums[0], y: nums[1]),
      copy: CGRect(x: nums[2], y: nums[3], width: nums[4], height: nums[5]),
      actions: CGRect(x: nums[6], y: nums[7], width: nums[8], height: nums[9]),
      bar: CGRect(x: nums[10], y: nums[11], width: nums[12], height: nums[13])
    )
    let v = s.pull(CGVector(dx: nums[14], dy: nums[15]))
    return "\(fmt(Double(v.dx))) \(fmt(Double(v.dy)))"
  case "scale":
    let s = HoldMenuStretch(
      origin: CGPoint(x: nums[0], y: nums[1]),
      copy: CGRect(x: nums[2], y: nums[3], width: nums[4], height: nums[5]),
      actions: CGRect(x: nums[6], y: nums[7], width: nums[8], height: nums[9]),
      bar: CGRect(x: nums[10], y: nums[11], width: nums[12], height: nums[13])
    )
    let sc = s.scale(at: CGPoint(x: nums[14], y: nums[15]), enteredSurface: nums[16] != 0)
    return fmt(Double(sc))
  case "kept":
    let s = HoldMenuStretch(
      origin: CGPoint(x: nums[0], y: nums[1]),
      copy: CGRect(x: nums[2], y: nums[3], width: nums[4], height: nums[5]),
      actions: CGRect(x: nums[6], y: nums[7], width: nums[8], height: nums[9]),
      bar: CGRect(x: nums[10], y: nums[11], width: nums[12], height: nums[13])
    )
    let v = s.kept(CGVector(dx: nums[14], dy: nums[15]), clipTop: CGFloat(nums[16]))
    return "\(fmt(Double(v.dx))) \(fmt(Double(v.dy)))"
  case "spring":
    var sp = HoldMenuSpring(value: CGFloat(nums[0]))
    let aim = CGFloat(nums[1])
    let dt = CGFloat(nums[2])
    let count = Int(nums[3])
    let drag = nums.count > 4 && nums[4] != 0 ? HoldMenuDrag.liquidGlass : HoldMenuDrag.ios18
    for _ in 0..<count {
      sp.step(toward: aim, by: dt, omega: drag.omega, damping: drag.damping)
    }
    return "\(fmt(Double(sp.value))) \(sp.settled(at: aim, within: 0.02) ? "1" : "0")"
  default:
    return "err"
  }
}

while let line = readLine() {
  if line.isEmpty { continue }
  let parts = line.split(separator: " ")
  switch parts.first {
  case "P": print(runPlacement(parts))
  case "N": print(runSnap(parts))
  case "R": print(runRow(parts))
  case "S": print(runSlide(line))
  case "T": print(runStretch(parts))
  default: print("unknown")
  }
}
