import AVFoundation
import AppKit
import Foundation
import Vision

// The server supplies a single temporary local file. No website sessions are read.
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let asset = AVURLAsset(url: url)
let duration = asset.duration.seconds
func send(_ object: [String: Any]) {
  guard var bytes = try? JSONSerialization.data(withJSONObject: object) else { return }
  bytes.append(10)
  FileHandle.standardOutput.write(bytes)
}
func fail(_ reason: String) -> Never {
  send(["error": reason])
  exit(1)
}
guard duration.isFinite && duration > 0 && duration < 86400 && !asset.hasProtectedContent else {
  fail("请提供可解码的本地音视频文件。")
}
let total = Int(duration * 1000)
if CommandLine.arguments[2] == "audio" {
  guard let track = asset.tracks(withMediaType: .audio).first else { fail("未找到音轨，请导入带声音的回放。") }
  let output = AVAssetReaderTrackOutput(
    track: track,
    outputSettings: [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1,
      AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false,
      AVLinearPCMIsNonInterleaved: false,
    ])
  guard let reader = try? AVAssetReader(asset: asset), reader.canAdd(output) else { fail("无法读取音轨") }
  reader.add(output)
  guard reader.startReading() else { fail("音频解码失败") }
  var block = Data()
  var offset = 0.0
  func flush(_ size: Int) {
    let data = block.prefix(size)
    send(["time": Int(offset.rounded()), "total": total, "pcm": data.base64EncodedString()])
    offset += Double(size) / 64.0
    block.removeFirst(size)
  }
  while let buffer = output.copyNextSampleBuffer() {
    guard let samples = CMSampleBufferGetDataBuffer(buffer) else { continue }
    let time = max(0, CMSampleBufferGetPresentationTimeStamp(buffer).seconds * 1000)
    if abs(time - offset - Double(block.count) / 64) > 100 && !block.isEmpty { flush(block.count) }
    if block.isEmpty { offset = time }
    let size = CMBlockBufferGetDataLength(samples)
    var data = Data(count: size)
    let status = data.withUnsafeMutableBytes { ptr in
      CMBlockBufferCopyDataBytes(
        samples, atOffset: 0, dataLength: size, destination: ptr.baseAddress!)
    }
    guard status == kCMBlockBufferNoErr else { fail("音频分段读取失败") }
    block.append(data)
    while block.count >= 16 * 64000 {
      // Look for the quietest 120 ms between 11 s and 16 s.
      var cut = 15 * 64000
      var best = Double.infinity
      block.withUnsafeBytes { raw in
        let xs = raw.bindMemory(to: Float.self)
        for i in stride(from: 11 * 16000, to: 16 * 16000 - 1920, by: 640) {
          var sum = 0.0
          for j in i..<(i + 1920) { sum += Double(abs(xs[j])) }
          if sum < best {
            best = sum
            cut = (i + 960) * 4
          }
        }
      }
      flush(cut)
    }
  }
  if reader.status != .completed { fail("音轨读取不完整，请检查文件") }
  if !block.isEmpty { flush(block.count) }
} else if !asset.tracks(withMediaType: .video).isEmpty {
  let generator = AVAssetImageGenerator(asset: asset)
  generator.appliesPreferredTrackTransform = true
  generator.maximumSize = CGSize(width: 1280, height: 900)
  generator.requestedTimeToleranceBefore = .zero
  generator.requestedTimeToleranceAfter = CMTime(seconds: 1, preferredTimescale: 600)
  let stable = CommandLine.arguments[2] == "stable"
  // The director may cut to the lecturer while the same slide stays up.
  struct Candidate {
    var pixels: [UInt8]
    var first: Int
    var seen: Int
    var last: Int
    var emitted: Bool
    var full: Bool
  }
  var candidates = [Candidate]()
  var previous = [UInt8]()
  var last = ""
  var count = 0
  for time in stride(from: 0, to: total, by: stable ? 15000 : 6000) {
    autoreleasepool {
      var actual = CMTime.zero
      guard
        let sourceFrame = try? generator.copyCGImage(
          at: CMTime(value: Int64(time), timescale: 1000), actualTime: &actual)
      else { return }
      func sample(_ frame: CGImage) -> [UInt8] {
        var pixels = [UInt8](repeating: 0, count: 96 * 54)
        pixels.withUnsafeMutableBytes { ptr in
          let context = CGContext(data: ptr.baseAddress, width: 96, height: 54, bitsPerComponent: 8, bytesPerRow: 96,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)
          context?.interpolationQuality = .medium
          context?.draw(frame, in: CGRect(x: 0, y: 0, width: 96, height: 54))
        }
        return pixels
      }
      func diff(_ a: [UInt8], _ b: [UInt8]) -> Int {
        var delta = 0
        for i in 0..<(96 * 46) { delta += abs(Int(a[i]) - Int(b[i])) }
        return delta
      }
      var frame = sourceFrame
      var pixels = sample(frame)
      var since = time
      if stable {
        let full = pixels.filter { $0 > 176 }.count > 96 * 54 * 2 / 3
        if !full {
          frame = sourceFrame.cropping(to: CGRect(x: 0, y: 0, width: sourceFrame.width, height: sourceFrame.height / 2)) ?? sourceFrame
          pixels = sample(frame)
        }
        candidates.removeAll { time - $0.last > 90000 }
        guard let i = candidates.firstIndex(where: { $0.full == full && diff(pixels,$0.pixels) < 96 * 46 * (full ? 10 : 5) }) else {
          candidates.append(Candidate(pixels:pixels,first:time,seen:1,last:time,emitted:false,full:full))
          return
        }
        candidates[i].last = time
        candidates[i].seen += 1
        since = candidates[i].first
        guard !candidates[i].emitted && candidates[i].seen >= 4 && time - since >= 120000 else { return }
        candidates[i].emitted = true
        if !full && candidates.contains(where: { $0.full && $0.emitted && time - $0.last < 60000 }) { return }
      } else {
        if !previous.isEmpty && diff(pixels,previous) < 96 * 46 * 5 { return }
        previous = pixels
      }
      let request = VNRecognizeTextRequest()
      request.recognitionLanguages = ["zh-Hans", "en-US"]
      request.recognitionLevel = .accurate
      try? VNImageRequestHandler(cgImage: frame).perform([request])
      let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(
        separator: " ")
      guard text.count >= 5, text != last else { return }
      last = text
      let image = NSBitmapImageRep(cgImage: frame)
      var data: [String: Any] = [
        "time": stable ? since : Int(actual.seconds * 1000), "total": total, "text": String(text.prefix(450)),
      ]
      if count < 180,
        let jpg = image.representation(using: .jpeg, properties: [.compressionFactor: 0.55]),
        jpg.count <= 220000
      {
        data["jpg"] = jpg.base64EncodedString()
        count += 1
      }
      send(data)
    }
  }
}
