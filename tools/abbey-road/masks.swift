// masks.swift <picture> <out dir> people|things : one mask per person, or per thing that stands out, as PNGs the picture's size.
import CoreImage
import Foundation
import Vision

let args = CommandLine.arguments
let picture = URL(fileURLWithPath: args[1])
let out = URL(fileURLWithPath: args[2])
let what = args.count > 3 ? args[3] : "people"
let handler = VNImageRequestHandler(url: picture, options: [:])
let context = CIContext()

func save(_ buffer: CVPixelBuffer, _ name: String) throws {
    let image = CIImage(cvPixelBuffer: buffer)
    try context.writePNGRepresentation(
        of: image, to: out.appendingPathComponent(name), format: .L8,
        colorSpace: CGColorSpace(name: CGColorSpace.linearGray)!)
}

if what == "people" {
    let request = VNGeneratePersonInstanceMaskRequest()
    try handler.perform([request])
    guard let found = request.results?.first else {
        print("no people found")
        exit(1)
    }
    print("people:", found.allInstances.count)
    for i in found.allInstances {
        try save(try found.generateScaledMaskForImage(forInstances: [i], from: handler), "person_\(i).png")
    }
} else {
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])
    guard let found = request.results?.first else {
        print("nothing stands out")
        exit(1)
    }
    print("things:", found.allInstances.count)
    for i in found.allInstances {
        try save(try found.generateScaledMaskForImage(forInstances: [i], from: handler), "thing_\(i).png")
    }
}
