import AppKit
import Foundation
import PDFKit
import Vision

struct PDFBookMeta: Codable, Equatable, Sendable, Identifiable {
    let id: String
    var title: String
    let filename: String
    let pageCount: Int
    var lastPage: Int
    let addedAt: Double
    var lastOpenedAt: Double
    let hasCover: Bool
    var verifiedPages: [Int]
}

struct PDFOutlineEntry: Codable, Equatable, Sendable {
    let title: String
    let page: Int
    let depth: Int
}

struct PDFWordToken: Codable, Equatable, Sendable {
    let i: Int
    let w: String
    let sentence: String
    let surrounding: String
    let x: Double       // normalized 0..1 left
    let y: Double       // normalized 0..1 top
    let width: Double   // normalized 0..1 width
    let height: Double  // normalized 0..1 height
}

struct PDFPageOverlay: Codable, Equatable, Sendable {
    static let currentSchemaVersion = 2
    let bookId: String
    let page: Int
    let verified: Bool
    let engine: String
    let fullText: String
    let tokens: [PDFWordToken]
    let schemaVersion: Int?
}

/// Manages imported PDF books, fast on-demand PDFKit page rendering, instant Apple Vision word hitboxes
/// (with background next-page pre-scanning), and permanent per-page Gemma 4 Hybrid Visual verification.
final class PDFBookStore: @unchecked Sendable {
    static let shared = PDFBookStore()

    private let lock = NSLock()
    private let prefetchQueue = DispatchQueue(label: "com.alqamus.pdf.prefetch", qos: .utility)

    private var docCache: [String: PDFDocument] = [:]
    private var docOrder: [String] = []
    private var jpegCache: [String: Data] = [:]
    private var jpegOrder: [String] = []
    private var inFlightPrefetch: Set<String> = []

    static var booksDirectoryURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        let dir = base.appendingPathComponent("Qamus/books", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.standardizedFileURL
    }

    private var libraryURL: URL {
        Self.booksDirectoryURL.appendingPathComponent("library.json")
    }

    private func pdfURL(for id: String) -> URL {
        Self.booksDirectoryURL.appendingPathComponent("\(id).pdf")
    }

    private func coverURL(for id: String) -> URL {
        Self.booksDirectoryURL.appendingPathComponent("\(id)_cover.jpg")
    }

    private func pagesDirURL(for id: String) -> URL {
        let dir = Self.booksDirectoryURL.appendingPathComponent("\(id)_pages", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private func pageCacheURL(bookId: String, page: Int) -> URL {
        pagesDirURL(for: bookId).appendingPathComponent("page_\(page).json")
    }

    // MARK: - Library Metadata

    func listBooks() -> [PDFBookMeta] {
        lock.lock()
        defer { lock.unlock() }
        return loadLibraryUnlocked().sorted { $0.lastOpenedAt > $1.lastOpenedAt }
    }

    func book(id: String) -> PDFBookMeta? {
        lock.lock()
        defer { lock.unlock() }
        return loadLibraryUnlocked().first { $0.id == id }
    }

    private func loadLibraryUnlocked() -> [PDFBookMeta] {
        guard let data = try? Data(contentsOf: libraryURL),
              let list = try? JSONDecoder().decode([PDFBookMeta].self, from: data) else {
            return []
        }
        return list
    }

    private func saveLibraryUnlocked(_ books: [PDFBookMeta]) {
        if let data = try? JSONEncoder().encode(books) {
            try? data.write(to: libraryURL, options: .atomic)
        }
    }

    func importPDF(from sourceURL: URL) throws -> PDFBookMeta {
        let accessing = sourceURL.startAccessingSecurityScopedResource()
        defer { if accessing { sourceURL.stopAccessingSecurityScopedResource() } }

        guard let srcDoc = PDFDocument(url: sourceURL), srcDoc.pageCount > 0 else {
            throw NSError(domain: "QamusPDF", code: 1, userInfo: [NSLocalizedDescriptionKey: "Could not open PDF document."])
        }

        let id = "b_" + UUID().uuidString.lowercased().prefix(12)
        let dstURL = pdfURL(for: id)
        try FileManager.default.copyItem(at: sourceURL, to: dstURL)

        let rawTitle = (srcDoc.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let fallbackTitle = sourceURL.deletingPathExtension().lastPathComponent
            .replacingOccurrences(of: "_", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let title = (!rawTitle.isEmpty && rawTitle.count >= 2 && !rawTitle.lowercased().hasPrefix("microsoft word"))
            ? rawTitle
            : (fallbackTitle.isEmpty ? "Untitled Book" : fallbackTitle)

        // Generate crisp page-1 cover thumbnail
        var hasCover = false
        if let firstPage = srcDoc.page(at: 0),
           let cg = Self.renderPageCGImage(firstPage, targetWidth: 380),
           let jpg = NSBitmapImageRep(cgImage: cg).representation(using: .jpeg, properties: [.compressionFactor: 0.82]) {
            try? jpg.write(to: coverURL(for: id), options: .atomic)
            hasCover = true
        }

        let now = Date().timeIntervalSince1970 * 1000
        let meta = PDFBookMeta(
            id: id,
            title: title,
            filename: sourceURL.lastPathComponent,
            pageCount: srcDoc.pageCount,
            lastPage: 1,
            addedAt: now,
            lastOpenedAt: now,
            hasCover: hasCover,
            verifiedPages: []
        )

        lock.lock()
        var all = loadLibraryUnlocked()
        all.insert(meta, at: 0)
        saveLibraryUnlocked(all)
        lock.unlock()

        // Kick off instant page 1 overlay prefetch in the background
        schedulePrefetch(bookId: id, page: 1, pageCount: meta.pageCount)
        return meta
    }

    func deleteBook(id: String) {
        lock.lock()
        var all = loadLibraryUnlocked()
        all.removeAll { $0.id == id }
        saveLibraryUnlocked(all)
        docCache.removeValue(forKey: id)
        docOrder.removeAll { $0 == id }
        jpegCache = jpegCache.filter { !$0.key.hasPrefix("\(id):") }
        jpegOrder.removeAll { $0.hasPrefix("\(id):") }
        lock.unlock()

        let fm = FileManager.default
        try? fm.removeItem(at: pdfURL(for: id))
        try? fm.removeItem(at: coverURL(for: id))
        try? fm.removeItem(at: Self.booksDirectoryURL.appendingPathComponent("\(id)_pages"))
    }

    func updateProgress(bookId: String, page: Int) {
        lock.lock()
        var all = loadLibraryUnlocked()
        if let idx = all.firstIndex(where: { $0.id == bookId }) {
            let clamped = max(1, min(all[idx].pageCount, page))
            all[idx].lastPage = clamped
            all[idx].lastOpenedAt = Date().timeIntervalSince1970 * 1000
            saveLibraryUnlocked(all)
        }
        lock.unlock()
    }

    private func markPageVerified(bookId: String, page: Int) {
        lock.lock()
        var all = loadLibraryUnlocked()
        if let idx = all.firstIndex(where: { $0.id == bookId }) {
            if !all[idx].verifiedPages.contains(page) {
                all[idx].verifiedPages.append(page)
                all[idx].verifiedPages.sort()
                saveLibraryUnlocked(all)
            }
        }
        lock.unlock()
    }

    // MARK: - PDFDocument & Page Image Rendering

    private func document(for bookId: String) -> PDFDocument? {
        lock.lock()
        if let cached = docCache[bookId] {
            if let i = docOrder.firstIndex(of: bookId) { docOrder.remove(at: i) }
            docOrder.append(bookId)
            lock.unlock()
            return cached
        }
        lock.unlock()

        let url = pdfURL(for: bookId)
        guard FileManager.default.fileExists(atPath: url.path),
              let doc = PDFDocument(url: url) else {
            return nil
        }

        lock.lock()
        docCache[bookId] = doc
        docOrder.append(bookId)
        while docOrder.count > 3 {
            let evict = docOrder.removeFirst()
            docCache.removeValue(forKey: evict)
        }
        lock.unlock()
        return doc
    }

    func outline(for bookId: String) -> [PDFOutlineEntry] {
        guard let doc = document(for: bookId), let root = doc.outlineRoot else { return [] }
        var entries: [PDFOutlineEntry] = []
        func walk(_ node: PDFOutline, depth: Int) {
            if entries.count >= 400 { return }
            for i in 0..<node.numberOfChildren {
                guard let child = node.child(at: i) else { continue }
                let label = (child.label ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if !label.isEmpty, let destPage = child.destination?.page {
                    let pageIdx = doc.index(for: destPage)
                    if pageIdx != NSNotFound {
                        entries.append(PDFOutlineEntry(title: label, page: pageIdx + 1, depth: depth))
                    }
                }
                if depth < 3 {
                    walk(child, depth: depth + 1)
                }
            }
        }
        walk(root, depth: 0)
        return entries
    }

    func coverJPEG(for bookId: String) -> Data? {
        try? Data(contentsOf: coverURL(for: bookId))
    }

    func renderPageJPEG(bookId: String, page: Int) -> Data? {
        let key = "\(bookId):\(page)"
        lock.lock()
        if let hit = jpegCache[key] {
            if let i = jpegOrder.firstIndex(of: key) { jpegOrder.remove(at: i) }
            jpegOrder.append(key)
            lock.unlock()
            return hit
        }
        lock.unlock()

        guard let doc = document(for: bookId),
              page >= 1, page <= doc.pageCount,
              let pdfPage = doc.page(at: page - 1),
              let cg = Self.renderPageCGImage(pdfPage, targetWidth: 1680),
              let jpg = NSBitmapImageRep(cgImage: cg).representation(using: .jpeg, properties: [.compressionFactor: 0.86]) else {
            return nil
        }

        lock.lock()
        jpegCache[key] = jpg
        jpegOrder.append(key)
        while jpegOrder.count > 14 {
            let evict = jpegOrder.removeFirst()
            jpegCache.removeValue(forKey: evict)
        }
        lock.unlock()
        return jpg
    }

    /// PDFKit documents are not thread-safe, and pages are drawn from the web server's concurrent queue (page image +
    /// overlay requests arrive together) and from the prefetch queue at once. Drawing is serialized.
    private static let renderLock = NSLock()

    private static func renderPageCGImage(_ page: PDFPage, targetWidth: CGFloat) -> CGImage? {
        renderLock.lock()
        defer { renderLock.unlock() }
        let rect = page.bounds(for: .mediaBox)
        guard rect.width > 1, rect.height > 1 else { return nil }
        let scale = max(1.0, min(3.2, targetWidth / rect.width))
        let w = Int((rect.width * scale).rounded())
        let h = Int((rect.height * scale).rounded())
        guard let ctx = CGContext(
            data: nil,
            width: w,
            height: h,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }

        ctx.interpolationQuality = .high
        ctx.setFillColor(NSColor.white.cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.scaleBy(x: scale, y: scale)
        ctx.translateBy(x: -rect.origin.x, y: -rect.origin.y)
        page.draw(with: .mediaBox, to: ctx)
        return ctx.makeImage()
    }

    // MARK: - Tier 1: Instant Apple Vision Word Overlay (~0.16s) + Next-Page Prefetch

    func overlayForPage(bookId: String, page: Int, triggerPrefetch: Bool = true) -> PDFPageOverlay? {
        guard let doc = document(for: bookId), page >= 1, page <= doc.pageCount else { return nil }

        let cacheFile = pageCacheURL(bookId: bookId, page: page)
        if let data = try? Data(contentsOf: cacheFile),
           let cached = try? JSONDecoder().decode(PDFPageOverlay.self, from: data),
           cached.verified || (cached.schemaVersion ?? 1) >= PDFPageOverlay.currentSchemaVersion {
            if triggerPrefetch, page + 1 <= doc.pageCount {
                schedulePrefetch(bookId: bookId, page: page + 1, pageCount: doc.pageCount)
            }
            return cached
        }

        guard let pdfPage = doc.page(at: page - 1),
              let cg = Self.renderPageCGImage(pdfPage, targetWidth: 1850) else {
            return nil
        }

        let overlay = Self.recognizeOverlayWithVision(cgImage: cg, bookId: bookId, page: page)
        if let encoded = try? JSONEncoder().encode(overlay) {
            try? encoded.write(to: cacheFile, options: .atomic)
        }

        if triggerPrefetch, page + 1 <= doc.pageCount {
            schedulePrefetch(bookId: bookId, page: page + 1, pageCount: doc.pageCount)
        }
        return overlay
    }

    private func schedulePrefetch(bookId: String, page: Int, pageCount: Int) {
        guard page >= 1, page <= pageCount else { return }
        let cacheFile = pageCacheURL(bookId: bookId, page: page)
        if FileManager.default.fileExists(atPath: cacheFile.path) { return }

        let key = "\(bookId):\(page)"
        lock.lock()
        if inFlightPrefetch.contains(key) {
            lock.unlock()
            return
        }
        inFlightPrefetch.insert(key)
        lock.unlock()

        prefetchQueue.async { [weak self] in
            guard let self else { return }
            _ = self.renderPageJPEG(bookId: bookId, page: page)
            _ = self.overlayForPage(bookId: bookId, page: page, triggerPrefetch: false)
            self.lock.lock()
            self.inFlightPrefetch.remove(key)
            self.lock.unlock()
        }
    }

    private struct RawVisionLine {
        let text: String
        let box: CGRect       // Vision normalized bottom-left
        let words: [(word: String, range: Range<String.Index>, box: CGRect)]
    }

    private static let arabicWordRegex = try! NSRegularExpression(
        pattern: "[\\u0621-\\u063A\\u0641-\\u064A\\u064B-\\u065F\\u0670\\u0640]+"
    )

    private static func extractVisionLines(from cgImage: CGImage, yOffsetPx: CGFloat = 0, fullHeightPx: CGFloat? = nil) -> [RawVisionLine] {
        let request = VNRecognizeTextRequest()
        request.revision = VNRecognizeTextRequestRevision3
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.automaticallyDetectsLanguage = false
        request.recognitionLanguages = ["ar-SA", "ar"]

        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        try? handler.perform([request])

        let cropH = CGFloat(cgImage.height)
        let fullH = fullHeightPx ?? cropH
        func remapBox(_ b: CGRect) -> CGRect {
            guard fullHeightPx != nil, fullH > 0 else { return b }
            let topPx = yOffsetPx + (1.0 - b.maxY) * cropH
            let botPx = yOffsetPx + (1.0 - b.minY) * cropH
            let fullMinY = max(0, 1.0 - (botPx / fullH))
            let fullMaxY = min(1.0, 1.0 - (topPx / fullH))
            return CGRect(x: b.minX, y: fullMinY, width: b.width, height: max(0.001, fullMaxY - fullMinY))
        }

        var lines: [RawVisionLine] = []
        for obs in request.results ?? [] {
            guard let cand = obs.topCandidates(1).first else { continue }
            let str = cand.string
            let ns = str as NSString
            let matches = arabicWordRegex.matches(in: str, range: NSRange(location: 0, length: ns.length))
            var lineWords: [(String, Range<String.Index>, CGRect)] = []
            for m in matches {
                guard let swiftRange = Range(m.range, in: str) else { continue }
                let word = String(str[swiftRange])
                if let rectObs = try? cand.boundingBox(for: swiftRange) {
                    lineWords.append((word, swiftRange, remapBox(rectObs.boundingBox)))
                }
            }
            if !lineWords.isEmpty || !str.trimmingCharacters(in: .whitespaces).isEmpty {
                lines.append(RawVisionLine(text: str, box: remapBox(obs.boundingBox), words: lineWords))
            }
        }
        return lines
    }

    /// Detects horizontal bands of dark printed ink that Apple Vision skipped on full-page scans
    /// (typically isolated short/indented paragraphs) and re-runs Vision on tight crops (~40 ms each)
    /// so 100% of printed lines receive clickable word hitboxes.
    private static func recoverMissedInkBands(in cgImage: CGImage, existingLines: [RawVisionLine]) -> [RawVisionLine] {
        let w = cgImage.width
        let h = cgImage.height
        guard w > 100, h > 100,
              let provider = cgImage.dataProvider,
              let cfData = provider.data,
              let ptr = CFDataGetBytePtr(cfData) else {
            return []
        }

        let bytesPerRow = cgImage.bytesPerRow
        let bpp = max(1, cgImage.bitsPerPixel / 8)
        guard bpp >= 3 else { return [] }
        let x0 = Int(Double(w) * 0.08)
        let x1 = Int(Double(w) * 0.92)
        let byteLen = CFDataGetLength(cfData)

        var rowDark = [Int](repeating: 0, count: h)
        for y in 0..<h {
            let rowBase = y * bytesPerRow
            if rowBase + x1 * bpp >= byteLen { break }
            var c = 0
            var x = x0
            while x < x1 {
                let p = rowBase + x * bpp
                if ptr[p] < 165 && ptr[p + 1] < 165 && ptr[p + 2] < 165 {
                    c += 1
                }
                x += 2
            }
            rowDark[y] = c
        }

        // Group contiguous dark rows into line bands
        var rawBands: [(Int, Int)] = []
        var inBand = false
        var startY = 0
        let minBandPx = max(6, Int(Double(h) * 0.003))
        for y in 0..<h {
            let hasInk = rowDark[y] >= 8
            if hasInk && !inBand {
                inBand = true
                startY = y
            } else if !hasInk && inBand {
                if y - startY >= minBandPx { rawBands.append((startY, y)) }
                inBand = false
            }
        }
        if inBand && h - startY >= minBandPx { rawBands.append((startY, h)) }

        // Merge diacritic/ascender sub-bands belonging to the same text line (~0.9% page height)
        let mergeGap = max(8, Int(Double(h) * 0.009))
        var merged: [(Int, Int)] = []
        for b in rawBands {
            if let last = merged.last, b.0 - last.1 <= mergeGap {
                merged[merged.count - 1].1 = b.1
            } else {
                merged.append(b)
            }
        }

        // Filter to bands NOT already covered by Pass-1 Vision boxes
        let covered: [(Double, Double)] = existingLines.map { (1.0 - Double($0.box.maxY), 1.0 - Double($0.box.minY)) }
        let missed = merged.filter { b in
            let yMin = Double(b.0) / Double(h)
            let yMax = Double(b.1) / Double(h)
            let mid = (yMin + yMax) * 0.5
            if (yMax - yMin) < 0.004 { return false }  // thin horizontal rule
            if mid < 0.03 || mid > 0.93 { return false } // running headers/page number
            return !covered.contains { c in mid >= c.0 - 0.006 && mid <= c.1 + 0.006 }
        }

        guard !missed.isEmpty else { return [] }

        // Helper: find horizontal ink bounds [minX..maxX] inside a Y band so fallback crops have zero excessive white margins
        func horizontalInkBounds(y0: Int, y1: Int) -> (Int, Int) {
            var minX = x1, maxX = x0
            for y in y0..<y1 {
                let rowBase = y * bytesPerRow
                if rowBase + x1 * bpp >= byteLen { break }
                var x = x0
                while x < x1 {
                    let p = rowBase + x * bpp
                    if ptr[p] < 165 && ptr[p + 1] < 165 && ptr[p + 2] < 165 {
                        if x < minX { minX = x }
                        if x > maxX { maxX = x }
                    }
                    x += 2
                }
            }
            if minX >= maxX { return (0, w) }
            let hPad = max(24, Int(Double(w) * 0.025))
            return (max(0, minX - hPad), min(w, maxX + hPad))
        }

        var recovered: [RawVisionLine] = []
        // Try tight padding first (Vision's line detector is sensitive to excessive vertical white space!),
        // then retry with tight horizontal+vertical ink bounds if needed.
        let padFractions: [Double] = [0.008, 0.012, 0.005]
        for b in missed.prefix(10) {
            var cropLines: [RawVisionLine] = []
            for pf in padFractions {
                let pad = max(8, Int(Double(h) * pf))
                let cy0 = max(0, b.0 - pad)
                let cy1 = min(h, b.1 + pad)
                let cropRect = CGRect(x: 0, y: cy0, width: w, height: cy1 - cy0)
                if let crop = cgImage.cropping(to: cropRect) {
                    cropLines = extractVisionLines(from: crop, yOffsetPx: CGFloat(cy0), fullHeightPx: CGFloat(h))
                    if !cropLines.isEmpty { break }
                }
            }
            // Final fallback: tight crop on BOTH X and Y ink bounds, then remap X back to full page
            if cropLines.isEmpty {
                let pad = max(10, Int(Double(h) * 0.009))
                let cy0 = max(0, b.0 - pad)
                let cy1 = min(h, b.1 + pad)
                let (cx0, cx1) = horizontalInkBounds(y0: b.0, y1: b.1)
                let cropW = CGFloat(cx1 - cx0)
                if cropW > 30, let crop = cgImage.cropping(to: CGRect(x: cx0, y: cy0, width: cx1 - cx0, height: cy1 - cy0)) {
                    let rawCrop = extractVisionLines(from: crop, yOffsetPx: CGFloat(cy0), fullHeightPx: CGFloat(h))
                    let fullW = CGFloat(w)
                    cropLines = rawCrop.map { ln in
                        func remapX(_ r: CGRect) -> CGRect {
                            CGRect(
                                x: (CGFloat(cx0) + r.minX * cropW) / fullW,
                                y: r.minY,
                                width: (r.width * cropW) / fullW,
                                height: r.height
                            )
                        }
                        return RawVisionLine(
                            text: ln.text,
                            box: remapX(ln.box),
                            words: ln.words.map { ($0.word, $0.range, remapX($0.box)) }
                        )
                    }
                }
            }
            for cl in cropLines {
                let mid = 1.0 - Double(cl.box.midY)
                let already = covered.contains { c in mid >= c.0 - 0.006 && mid <= c.1 + 0.006 }
                    || recovered.contains { abs(Double($0.box.midY - cl.box.midY)) < 0.010 && abs(Double($0.box.midX - cl.box.midX)) < 0.15 }
                if !already {
                    recovered.append(cl)
                }
            }
        }
        return recovered
    }

    private static func recognizeOverlayWithVision(cgImage: CGImage, bookId: String, page: Int) -> PDFPageOverlay {
        var rawLines = extractVisionLines(from: cgImage)
        let extraLines = recoverMissedInkBands(in: cgImage, existingLines: rawLines)
        if !extraLines.isEmpty {
            rawLines.append(contentsOf: extraLines)
        }

        // Sort top-to-bottom; for lines on the same horizontal band (e.g. 2-column Arabic poetry), sort right-to-left!
        let avgH = rawLines.isEmpty ? 0.025 : (rawLines.map(\.box.height).reduce(0, +) / CGFloat(rawLines.count))
        let bandTol = max(0.010, avgH * 0.55)
        rawLines.sort { a, b in
            if abs(a.box.midY - b.box.midY) <= bandTol {
                return a.box.maxX > b.box.maxX   // RTL hemistich order
            }
            return a.box.midY > b.box.midY       // Vision Y=1 is top of page
        }

        let allLineTexts = rawLines.map(\.text)
        let fullText = allLineTexts.joined(separator: "\n")

        var tokens: [PDFWordToken] = []
        for (lineIdx, line) in rawLines.enumerated() {
            let lineStr = line.text
            for (word, range, box) in line.words {
                let (sentence, surrounding) = Self.contextWindow(
                    lines: allLineTexts,
                    lineIdx: lineIdx,
                    lineStr: lineStr,
                    wordRange: range
                )
                // Convert Vision bottom-left (0..1) -> CSS top-left (0..1) with slight tap padding
                let padX = 0.0025
                let padY = 0.002
                let cssX = max(0, Double(box.minX) - padX)
                let cssY = max(0, 1.0 - Double(box.maxY) - padY)
                let cssW = min(1.0 - cssX, Double(box.width) + padX * 2)
                let cssH = min(1.0 - cssY, Double(box.height) + padY * 2)

                tokens.append(PDFWordToken(
                    i: tokens.count,
                    w: word,
                    sentence: sentence,
                    surrounding: surrounding,
                    x: (cssX * 10000).rounded() / 10000,
                    y: (cssY * 10000).rounded() / 10000,
                    width: (cssW * 10000).rounded() / 10000,
                    height: (cssH * 10000).rounded() / 10000
                ))
            }
        }

        return PDFPageOverlay(
            bookId: bookId,
            page: page,
            verified: false,
            engine: "Apple Vision (Instant)",
            fullText: fullText,
            tokens: tokens,
            schemaVersion: PDFPageOverlay.currentSchemaVersion
        )
    }

    // MARK: - Tier 2: On-Demand Gemma 4 Hybrid Visual Verification (Cached Forever)

    func verifyPageWithAI(
        bookId: String,
        page: Int,
        ollamaBaseURL: String,
        activeModel: String,
        activeModelSupportsVision: Bool,
        visionFallbackModel: String
    ) async throws -> PDFPageOverlay {
        guard let doc = document(for: bookId),
              page >= 1, page <= doc.pageCount,
              let pdfPage = doc.page(at: page - 1),
              let cg = Self.renderPageCGImage(pdfPage, targetWidth: 1850) else {
            throw NSError(domain: "QamusPDF", code: 2, userInfo: [NSLocalizedDescriptionKey: "Could not render PDF page \(page)."])
        }

        // Always compute fresh Vision + Ink-Gap hitboxes so re-verifying recovers any previously missed lines!
        let baseOverlay = Self.recognizeOverlayWithVision(cgImage: cg, bookId: bookId, page: page)

        let nsImg = NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        let (verifiedText, engineLabel) = try await VisionOCRService.recognize(
            image: nsImg,
            mode: .hybridVisual,
            ollamaBaseURL: ollamaBaseURL,
            activeModel: activeModel,
            activeModelSupportsVision: activeModelSupportsVision,
            visionFallbackModel: visionFallbackModel
        )

        let upgradedTokens = Self.alignVerifiedText(verifiedText, onto: baseOverlay.tokens)
        let verifiedOverlay = PDFPageOverlay(
            bookId: bookId,
            page: page,
            verified: true,
            engine: engineLabel,
            fullText: verifiedText,
            tokens: upgradedTokens,
            schemaVersion: PDFPageOverlay.currentSchemaVersion
        )

        let cacheFile = pageCacheURL(bookId: bookId, page: page)
        if let encoded = try? JSONEncoder().encode(verifiedOverlay) {
            try? encoded.write(to: cacheFile, options: .atomic)
        }
        markPageVerified(bookId: bookId, page: page)
        return verifiedOverlay
    }

    /// Line-by-line alignment of Gemma 4's verified Arabic text back onto Apple Vision's word hitboxes.
    /// Matching lines first (by Y-band) prevents cross-line bleed even if Vision and Gemma 4 differ by a line.
    private static func alignVerifiedText(_ verifiedText: String, onto baseTokens: [PDFWordToken]) -> [PDFWordToken] {
        guard !baseTokens.isEmpty else { return [] }

        let verifiedLines = verifiedText
            .components(separatedBy: .newlines)
            .map { cleanMarkup($0) }
            .filter { !$0.isEmpty }

        struct VerifiedWord {
            let word: String
            let norm: String
            let sentence: String
            let surrounding: String
        }

        var vLineWords: [[VerifiedWord]] = []
        var vLineSets: [Set<String>] = []
        for (lIdx, line) in verifiedLines.enumerated() {
            let ns = line as NSString
            let matches = arabicWordRegex.matches(in: line, range: NSRange(location: 0, length: ns.length))
            var words: [VerifiedWord] = []
            for m in matches {
                guard let r = Range(m.range, in: line) else { continue }
                let w = String(line[r])
                let (sent, surr) = contextWindow(lines: verifiedLines, lineIdx: lIdx, lineStr: line, wordRange: r)
                words.append(VerifiedWord(word: w, norm: normAr(w), sentence: sent, surrounding: surr))
            }
            if !words.isEmpty {
                vLineWords.append(words)
                vLineSets.append(Set(words.map(\.norm).filter { !$0.isEmpty }))
            }
        }
        guard !vLineWords.isEmpty else { return baseTokens }

        // Group Vision hitboxes into visual Y-bands
        var bands: [[PDFWordToken]] = []
        for tok in baseTokens {
            if let lastFirst = bands.last?.first, abs(tok.y - lastFirst.y) <= 0.015 {
                bands[bands.count - 1].append(tok)
            } else {
                bands.append([tok])
            }
        }

        var result: [PDFWordToken] = []
        var lineCursor = 0

        for band in bands {
            let bSet = Set(band.map { normAr($0.w) }.filter { !$0.isEmpty })
            let lo = max(0, lineCursor - 1)
            let hi = min(vLineWords.count, lineCursor + 6)
            var bestLineIdx: Int?
            var bestLineScore = 0.0

            for li in lo..<hi {
                let vSet = vLineSets[li]
                let inter = bSet.intersection(vSet).count
                let denom = max(1, min(bSet.count, vSet.count))
                let overlap = Double(inter) / Double(denom)
                let penalty = Double(abs(li - lineCursor)) * 0.04
                let score = overlap - penalty
                if overlap >= 0.25 && score > bestLineScore {
                    bestLineScore = score
                    bestLineIdx = li
                }
            }

            guard let matchedLine = bestLineIdx else {
                // Keep band untouched if no verified line corresponds
                for tok in band {
                    result.append(PDFWordToken(
                        i: result.count, w: tok.w, sentence: tok.sentence, surrounding: tok.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                }
                continue
            }

            lineCursor = max(lineCursor, matchedLine + 1)
            let vWords = vLineWords[matchedLine]
            var wCursor = 0

            for tok in band {
                let tNorm = normAr(tok.w)
                let wEnd = min(vWords.count, wCursor + 5)
                var bestW: Int?
                var bestSim = 0.0
                for j in wCursor..<wEnd {
                    let sim = wordSimilarity(tNorm, vWords[j].norm)
                    let score = sim - Double(j - wCursor) * 0.04
                    if sim >= 0.45 && score > bestSim {
                        bestSim = score
                        bestW = j
                        if sim >= 0.99 && j == wCursor { break }
                    }
                }
                if let matchW = bestW {
                    let vw = vWords[matchW]
                    wCursor = matchW + 1
                    result.append(PDFWordToken(
                        i: result.count, w: vw.word, sentence: vw.sentence, surrounding: vw.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                } else {
                    let fb = vWords[min(wCursor, vWords.count - 1)]
                    result.append(PDFWordToken(
                        i: result.count, w: tok.w, sentence: fb.sentence, surrounding: fb.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                }
            }
        }
        return result
    }

    // MARK: - Context & Arabic String Helpers

    private static let stopChars = CharacterSet(charactersIn: ".؟!؛\n")

    private static func contextWindow(
        lines: [String],
        lineIdx: Int,
        lineStr: String,
        wordRange: Range<String.Index>
    ) -> (sentence: String, surrounding: String) {
        // Sentence within current line (or 1 neighbor line if sentence wraps)
        var s = wordRange.lowerBound
        while s > lineStr.startIndex {
            let prev = lineStr.index(before: s)
            if lineStr[prev].unicodeScalars.allSatisfy({ stopChars.contains($0) }) { break }
            s = prev
        }
        var e = wordRange.upperBound
        while e < lineStr.endIndex {
            if lineStr[e].unicodeScalars.allSatisfy({ stopChars.contains($0) }) {
                e = lineStr.index(after: e)
                break
            }
            e = lineStr.index(after: e)
        }
        var sentence = String(lineStr[s..<e]).trimmingCharacters(in: .whitespacesAndNewlines)
        if sentence.count < 24 {
            sentence = lineStr.trimmingCharacters(in: .whitespacesAndNewlines)
        }

        // Surrounding 3–5 line window (~460 chars) so wrapped clauses and footnotes are always included
        let lo = max(0, lineIdx - 2)
        let hi = min(lines.count - 1, lineIdx + 2)
        let joined = lines[lo...hi].joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        let surrounding = joined.count > 480 ? String(joined.prefix(480)) : joined
        return (sentence, surrounding.isEmpty ? sentence : surrounding)
    }

    private static func cleanMarkup(_ line: String) -> String {
        var s = line.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.range(of: "^[-_─━═=]{3,}$", options: .regularExpression) != nil { return "" }
        s = s.replacingOccurrences(of: "^#{1,6}\\s+", with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: "\\$?\\s*\\^\\s*\\{?\\s*\\(?[0-9\\u0660-\\u0669]+\\)?\\s*\\}?\\s*\\$?", with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: "</?sup[^>]*>", with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: "**", with: "")
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func normAr(_ s: String) -> String {
        let filtered = s.unicodeScalars.filter { scalar in
            let v = scalar.value
            if (0x064B...0x065F).contains(v) || v == 0x0670 || v == 0x0640 { return false }
            return (0x0621...0x064A).contains(v)
        }
        return String(String.UnicodeScalarView(filtered))
            .replacingOccurrences(of: "أ", with: "ا")
            .replacingOccurrences(of: "إ", with: "ا")
            .replacingOccurrences(of: "آ", with: "ا")
            .replacingOccurrences(of: "ٱ", with: "ا")
            .replacingOccurrences(of: "ى", with: "ي")
            .replacingOccurrences(of: "ة", with: "ه")
    }

    private static func wordSimilarity(_ a: String, _ b: String) -> Double {
        if a == b { return 1.0 }
        let ca = Array(a), cb = Array(b)
        let m = ca.count, n = cb.count
        if m == 0 || n == 0 { return 0.0 }
        var prev = Array(0...n)
        for i in 1...m {
            var curr = [i] + Array(repeating: 0, count: n)
            for j in 1...n {
                let cost = ca[i - 1] == cb[j - 1] ? 0 : 1
                curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
            }
            prev = curr
        }
        return 1.0 - (Double(prev[n]) / Double(max(m, n)))
    }
}
