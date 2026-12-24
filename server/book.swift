import Foundation
import PDFKit
import Vision

// Streaming output lets the reader use completed pages during long imports.
guard CommandLine.arguments.count > 2,
      let book = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])) else { exit(1) }
for arg in CommandLine.arguments.dropFirst(2) {
  guard let index = Int(arg), let page = book.page(at: index) else { continue }
  autoreleasepool {
    let pic = page.thumbnail(of: NSSize(width: 1400, height: 1850), for: .cropBox)
    guard let image = pic.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    request.usesLanguageCorrection = true
    do {
      try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
      let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
      let data = try JSONSerialization.data(withJSONObject: ["index": index, "text": text])
      FileHandle.standardOutput.write(data + Data([10]))
    } catch { return }
  }
}
