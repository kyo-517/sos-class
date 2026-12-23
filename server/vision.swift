import Foundation
import Vision
let data = FileHandle.standardInput.readDataToEndOfFile()
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.usesLanguageCorrection = true
do {
    try VNImageRequestHandler(data: data, options: [:]).perform([request])
    for result in request.results ?? [] {
        if let text = result.topCandidates(1).first { print(text.string) }
    }
} catch {
    exit(1)
}
