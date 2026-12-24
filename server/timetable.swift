import ApplicationServices
// Only read course labels and dates on the two visible Tongji sites.
import Cocoa

struct Marker: Codable {
  let time: Int
  let text: String
}
struct Lesson: Codable {
  var markers: [Marker]? = nil
  var lecture: Int? = nil
  var duration: Int? = nil
  let name: String
  let day: String
  let status: String
}
var result = [Lesson]()
func finish(_ message: String) -> Never {
  struct Response: Codable {
    let message: String
    let lessons: [Lesson]
  }
  let body = Response(message: message, lessons: result)
  print(String(data: try! JSONEncoder().encode(body), encoding: .utf8)!)
  exit(0)
}
guard AXIsProcessTrusted() else { finish("未获得辅助功能权限，可以直接选择课程日期。") }
guard
  let chrome = NSRunningApplication.runningApplications(withBundleIdentifier: "com.google.Chrome")
    .first
else { finish("请用 Chrome 打开同济课表。") }
func attr(_ e: AXUIElement, _ key: String) -> CFTypeRef? {
  var value: CFTypeRef?
  AXUIElementCopyAttributeValue(e, key as CFString, &value)
  return value
}
func children(_ e: AXUIElement) -> [AXUIElement] { attr(e, "AXChildren") as? [AXUIElement] ?? [] }
func has(_ e: AXUIElement, _ cls: String) -> Bool {
  (attr(e, "AXDOMClassList") as? [String] ?? []).contains(cls)
}
func value(_ e: AXUIElement) -> String {
  (attr(e, "AXValue") as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
}
func readTable(_ e: AXUIElement) {
  let parts = children(e)
  let days = parts.map(value).filter {
    $0.range(of: "^\\d+ 周[一二三四五六日]$", options: .regularExpression) != nil
  }
  let month = parts.map(value).first { $0.hasSuffix("月") } ?? ""
  for row in parts where has(row, "course_table_list") {
    let columns = children(row)
    guard columns.count == 8 && days.count == 7 else { continue }
    for (col, list) in columns.dropFirst().enumerated() {
      for card in children(list) where has(card, "status_video_complete") {
        guard let title = children(card).first(where: { has($0, "course_name") }),
          let node = children(title).first
        else { continue }
        let name = value(node)
        guard (name == "机器学习" && days[col].contains("周一")) || name == "操作系统" || name.hasPrefix("计算机数学基础") || name.hasPrefix("数学分析") else { continue }
        result.append(Lesson(name: name, day: month + days[col], status: "回放可用"))
      }
    }
  }
}
func milliseconds(_ clock: String) -> Int? {
  let fields = clock.split(separator: ":").compactMap {
    Int($0.trimmingCharacters(in: .whitespaces))
  }
  guard (2...3).contains(fields.count), fields.allSatisfy({ $0 >= 0 && $0 < 10000 }) else {
    return nil
  }
  return fields.reduce(0) { $0 * 60 + $1 } * 1000
}
func readReplay(_ area: AXUIElement) {
  var number: Int?
  var lectureName = ""
  var duration: Int?
  var markers = [Marker]()
  func collect(_ e: AXUIElement, _ depth: Int) {
    if depth > 15 || (depth > 0 && attr(e, "AXRole") as? String == "AXWebArea") { return }
    if has(e, "lst") && has(e, "on") {
      number = Int(attr(e, "AXTitle") as? String ?? "")
      lectureName = attr(e, "AXHelp") as? String ?? ""
    }
    if has(e, "vtime"), let node = children(e).first,
      let clock = value(node).split(separator: "/").last
    {
      duration = milliseconds(String(clock))
    }
    if has(e, "vmarks") {
      for pin in children(e) {
        let help = attr(pin, "AXHelp") as? String ?? ""
        guard let suffix = help.range(of: "[（(][0-9:]+[）)]$", options: .regularExpression),
          let time = milliseconds(String(help[suffix].dropFirst().dropLast()))
        else { continue }
        markers.append(Marker(time: time, text: String(help[..<suffix.lowerBound])))
      }
      return
    }
    for child in children(e) { collect(child, depth + 1) }
  }
  collect(area, 0)
  guard let n = number, !markers.isEmpty else { return }
  result.append(
    Lesson(
      markers: markers, lecture: n, duration: duration, name: "操作系统", day: lectureName,
      status: "可导入章节"))
}
func visit(_ e: AXUIElement, _ depth: Int = 0, _ allowed: Bool = false) {
  if depth > 26 { return }
  let role = attr(e, "AXRole") as? String
  var valid = allowed
  if role == "AXWebArea" {
    guard let url = attr(e, "AXURL") as? URL else { return }
    if let site = URL(string: ProcessInfo.processInfo.environment["OS_COURSE_URL"] ?? ""),
      let host = site.host, url.host == host && url.port == site.port && url.scheme == site.scheme
    {
      if url.path == "/lesson-map" {
        readReplay(e)
        return
      }
      for child in children(e) { visit(child, depth + 1, false) }
      return
    }
    guard url.scheme == "https" && url.host == "look.tongji.edu.cn" else { return }
    valid = true
    if url.path == "/livingroom" {
      let title = attr(e, "AXTitle") as? String ?? ""
      if let part = title.range(
        of: "^(机器学习|操作系统|计算机数学基础[IⅠ1]?|数学分析)\\s*\\d{4}-\\d{2}-\\d{2}", options: .regularExpression)
      {
        let item = String(title[part])
        result.append(
          Lesson(name: String(item.dropLast(10)).trimmingCharacters(in:.whitespaces), day: String(item.suffix(10)), status: "播放器已打开"))
      }
      return
    }
  }
  if valid && has(e, "app-wrap") {
    readTable(e)
    return
  }
  for child in children(e) { visit(child, depth + 1, valid) }
}
let app = AXUIElementCreateApplication(chrome.processIdentifier)
for window in attr(app, "AXWindows") as? [AXUIElement] ?? [] { visit(window) }
finish(result.isEmpty ? "未找到回放。请让课表在独立 Chrome 窗口中可见，或手动选择日期。" : "")
