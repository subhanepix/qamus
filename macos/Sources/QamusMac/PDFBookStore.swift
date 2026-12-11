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
    static let currentSchemaVersion = 3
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

    static func applyRename(_ title: String, to books: inout [PDFBookMeta], id: String) -> PDFBookMeta? {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty, !trimmed.isEmpty,
              let idx = books.firstIndex(where: { $0.id == id }) else { return nil }
        books[idx].title = trimmed
        return books[idx]
    }

    @discardableResult
    func renameBook(id: String, title: String) -> PDFBookMeta? {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty, !trimmed.isEmpty else { return nil }
        lock.lock()
        defer { lock.unlock() }
        var all = loadLibraryUnlocked()
        guard let updated = Self.applyRename(trimmed, to: &all, id: id) else { return nil }
        saveLibraryUnlocked(all)
        return updated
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
           let cached = try? JSONDecoder().decode(PDFPageOverlay.self, from: data) {
            if (cached.schemaVersion ?? 1) >= PDFPageOverlay.currentSchemaVersion {
                if triggerPrefetch, page + 1 <= doc.pageCount {
                    schedulePrefetch(bookId: bookId, page: page + 1, pageCount: doc.pageCount)
                }
                return cached
            }
            if cached.verified && !cached.fullText.isEmpty,
               let pdfPage = doc.page(at: page - 1),
               let cg = Self.renderPageCGImage(pdfPage, targetWidth: 1850) {
                let (_, lineGroups) = Self.recognizeVisionOverlayAndLines(cgImage: cg, bookId: bookId, page: page)
                let upgradedTokens = Self.alignVerifiedText(cached.fullText, ontoLineGroups: lineGroups)
                let upgraded = PDFPageOverlay(
                    bookId: bookId,
                    page: page,
                    verified: true,
                    engine: cached.engine,
                    fullText: cached.fullText,
                    tokens: upgradedTokens,
                    schemaVersion: PDFPageOverlay.currentSchemaVersion
                )
                if let encoded = try? JSONEncoder().encode(upgraded) {
                    try? encoded.write(to: cacheFile, options: .atomic)
                }
                if triggerPrefetch, page + 1 <= doc.pageCount {
                    schedulePrefetch(bookId: bookId, page: page + 1, pageCount: doc.pageCount)
                }
                return upgraded
            }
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

    internal struct RawVisionLine {
        let text: String
        let box: CGRect       // Vision normalized bottom-left
        let words: [(word: String, range: Range<String.Index>, box: CGRect)]
    }

    private static let arabicWordRegex = try! NSRegularExpression(
        pattern: "[\\u0621-\\u063A\\u0641-\\u064A\\u064B-\\u065F\\u0670\\u0671\\u0640]+"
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

    /// Orders Vision lines into natural Arabic reading order.
    /// When a contiguous vertical zone contains a 2-column prose split (e.g. marginal Qur'an + Tafsīr),
    /// emits the right column top-to-bottom followed by the left column top-to-bottom, while keeping
    /// paired 2-column Arabic poetry couplets side-by-side.
    internal static func orderVisionLinesForReading(_ lines: [RawVisionLine]) -> [RawVisionLine] {
        guard !lines.isEmpty else { return [] }
        let avgH = lines.map(\.box.height).reduce(0, +) / CGFloat(lines.count)
        let bandTol = max(0.010, avgH * 0.55)

        let sorted = lines.sorted { a, b in
            if abs(a.box.midY - b.box.midY) <= bandTol {
                return a.box.maxX > b.box.maxX
            }
            return a.box.midY > b.box.midY
        }

        func median(_ vals: [CGFloat]) -> CGFloat {
            guard !vals.isEmpty else { return 0 }
            let s = vals.sorted()
            let mid = s.count / 2
            return s.count % 2 == 0 ? (s[mid - 1] + s[mid]) * 0.5 : s[mid]
        }

        func isTwoColumnProseZone(_ slice: ArraySlice<RawVisionLine>, gutter g: CGFloat) -> (right: [RawVisionLine], left: [RawVisionLine])? {
            var right: [RawVisionLine] = []
            var left: [RawVisionLine] = []
            for ln in slice {
                if ln.box.minX >= g - 0.008 {
                    right.append(ln)
                } else if ln.box.maxX <= g + 0.008 {
                    left.append(ln)
                } else {
                    return nil
                }
            }
            guard right.count >= 3, left.count >= 3 else { return nil }
            let rMaxY = right.map(\.box.maxY).max() ?? 0
            let rMinY = right.map(\.box.minY).min() ?? 1
            let lMaxY = left.map(\.box.maxY).max() ?? 0
            let lMinY = left.map(\.box.minY).min() ?? 1
            let overlapY = min(rMaxY, lMaxY) - max(rMinY, lMinY)
            guard overlapY > max(0.04, bandTol * 2) else { return nil }

            let countDiff = abs(right.count - left.count)
            let nearestDists: [CGFloat] = right.map { r in
                left.map { abs(r.box.midY - $0.box.midY) }.min() ?? 1.0
            }
            let medDist = median(nearestDists)
            let rMedH = median(right.map(\.box.height))
            let lMedH = median(left.map(\.box.height))
            let heightDiff = max(rMedH, lMedH) > 0 ? abs(rMedH - lMedH) / max(rMedH, lMedH) : 0
            let rAvgWords = Double(right.map(\.words.count).reduce(0, +)) / Double(right.count)
            let lAvgWords = Double(left.map(\.words.count).reduce(0, +)) / Double(left.count)

            let looksLikeProse = countDiff >= 2
                || medDist > 0.006
                || heightDiff > 0.12
                || (rAvgWords >= 6.0 && lAvgWords >= 6.0)
            guard looksLikeProse else { return nil }

            let rSorted = right.sorted { $0.box.midY > $1.box.midY }
            let lSorted = left.sorted { $0.box.midY > $1.box.midY }
            return (rSorted, lSorted)
        }

        var ordered: [RawVisionLine] = []
        ordered.reserveCapacity(sorted.count)
        var i = 0
        while i < sorted.count {
            var bestEnd = i
            var bestCols: (right: [RawVisionLine], left: [RawVisionLine])?
            var bestSpan = 0

            var g: CGFloat = 0.30
            while g <= 0.701 {
                var j = i
                while j < sorted.count {
                    let b = sorted[j].box
                    let crosses = b.minX < g - 0.006 && b.maxX > g + 0.006
                    if crosses { break }
                    j += 1
                }
                let span = j - i
                if span >= 6 && span > bestSpan,
                   let cols = isTwoColumnProseZone(sorted[i..<j], gutter: g) {
                    bestSpan = span
                    bestEnd = j
                    bestCols = cols
                }
                g += 0.01
            }

            if let cols = bestCols {
                ordered.append(contentsOf: cols.right)
                ordered.append(contentsOf: cols.left)
                i = bestEnd
            } else {
                ordered.append(sorted[i])
                i += 1
            }
        }
        return ordered
    }

    private static func recognizeOverlayWithVision(cgImage: CGImage, bookId: String, page: Int) -> PDFPageOverlay {
        recognizeVisionOverlayAndLines(cgImage: cgImage, bookId: bookId, page: page).overlay
    }

    private static func recognizeVisionOverlayAndLines(
        cgImage: CGImage,
        bookId: String,
        page: Int
    ) -> (overlay: PDFPageOverlay, lineGroups: [[PDFWordToken]]) {
        var rawLines = extractVisionLines(from: cgImage)
        let extraLines = recoverMissedInkBands(in: cgImage, existingLines: rawLines)
        if !extraLines.isEmpty {
            rawLines.append(contentsOf: extraLines)
        }

        rawLines = orderVisionLinesForReading(rawLines)

        let allLineTexts = rawLines.map(\.text)
        let fullText = allLineTexts.joined(separator: "\n")

        var tokens: [PDFWordToken] = []
        var lineGroups: [[PDFWordToken]] = []
        for (lineIdx, line) in rawLines.enumerated() {
            let lineStr = line.text
            var group: [PDFWordToken] = []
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

                let tok = PDFWordToken(
                    i: tokens.count,
                    w: word,
                    sentence: sentence,
                    surrounding: surrounding,
                    x: (cssX * 10000).rounded() / 10000,
                    y: (cssY * 10000).rounded() / 10000,
                    width: (cssW * 10000).rounded() / 10000,
                    height: (cssH * 10000).rounded() / 10000
                )
                tokens.append(tok)
                group.append(tok)
            }
            if !group.isEmpty {
                lineGroups.append(group)
            }
        }

        let overlay = PDFPageOverlay(
            bookId: bookId,
            page: page,
            verified: false,
            engine: "Apple Vision (Instant)",
            fullText: fullText,
            tokens: tokens,
            schemaVersion: PDFPageOverlay.currentSchemaVersion
        )
        return (overlay, lineGroups)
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
        let (_, lineGroups) = Self.recognizeVisionOverlayAndLines(cgImage: cg, bookId: bookId, page: page)

        let nsImg = NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        let (verifiedText, engineLabel) = try await VisionOCRService.recognize(
            image: nsImg,
            mode: .hybridVisual,
            ollamaBaseURL: ollamaBaseURL,
            activeModel: activeModel,
            activeModelSupportsVision: activeModelSupportsVision,
            visionFallbackModel: visionFallbackModel
        )

        let upgradedTokens = Self.alignVerifiedText(verifiedText, ontoLineGroups: lineGroups)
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

    /// Fallback overload splitting flat tokens into visual horizontal bands (never merging across horizontal column jumps).
    internal static func alignVerifiedText(_ verifiedText: String, onto baseTokens: [PDFWordToken]) -> [PDFWordToken] {
        guard !baseTokens.isEmpty else { return [] }
        var bands: [[PDFWordToken]] = []
        for tok in baseTokens {
            if let last = bands.last?.last,
               abs(tok.y - last.y) <= 0.015,
               tok.x <= last.x + 0.03,
               (last.x - (tok.x + tok.width)) <= 0.08 {
                bands[bands.count - 1].append(tok)
            } else {
                bands.append([tok])
            }
        }
        return alignVerifiedText(verifiedText, ontoLineGroups: bands)
    }

    /// Length-aware safety gate preventing short function words (e.g. فيه, إلى, الله) from ever being overwritten by unrelated words.
    private static func isSafeWordSub(_ a: String, _ b: String, _ sim: Double) -> Bool {
        if a == b { return true }
        let maxLen = max(a.count, b.count)
        if maxLen <= 2 { return false }
        if maxLen == 3 { return sim >= 0.66 }
        if maxLen == 4 { return sim >= 0.70 }
        return sim >= 0.58
    }

    /// Global span-based semi-global DP alignment of Gemma 4's verified Arabic text back onto Vision line groups.
    /// Searches globally across the verified word stream so 2-column layouts (Qur'an + Tafsīr) and merged lines
    /// never miss or suffer cross-column bleeding.
    internal static func alignVerifiedText(_ verifiedText: String, ontoLineGroups lineGroups: [[PDFWordToken]]) -> [PDFWordToken] {
        let nonEmptyBands = lineGroups.filter { !$0.isEmpty }
        guard !nonEmptyBands.isEmpty else { return [] }

        let verifiedLines = verifiedText
            .components(separatedBy: .newlines)
            .map { cleanMarkup($0) }
            .filter { !$0.isEmpty }

        struct VerifiedWord {
            let word: String
            let norm: String
            let lineIdx: Int
            let sentence: String
            let surrounding: String
        }

        var vWords: [VerifiedWord] = []
        for (lIdx, line) in verifiedLines.enumerated() {
            let ns = line as NSString
            let matches = arabicWordRegex.matches(in: line, range: NSRange(location: 0, length: ns.length))
            for m in matches {
                guard let r = Range(m.range, in: line) else { continue }
                let w = String(line[r])
                let (sent, surr) = contextWindow(lines: verifiedLines, lineIdx: lIdx, lineStr: line, wordRange: r)
                vWords.append(VerifiedWord(word: w, norm: normAr(w), lineIdx: lIdx, sentence: sent, surrounding: surr))
            }
        }
        guard !vWords.isEmpty else {
            return nonEmptyBands.flatMap { $0 }.enumerated().map { idx, tok in
                PDFWordToken(i: idx, w: tok.w, sentence: tok.sentence, surrounding: tok.surrounding,
                             x: tok.x, y: tok.y, width: tok.width, height: tok.height)
            }
        }

        var normToIndices: [String: [Int]] = [:]
        for (idx, vw) in vWords.enumerated() where !vw.norm.isEmpty {
            normToIndices[vw.norm, default: []].append(idx)
        }

        var usedMask = [Bool](repeating: false, count: vWords.count)
        var lastEndPos: Int? = nil
        var result: [PDFWordToken] = []

        func dpAlign(bNorms: [String], wStart: Int, wEnd: Int) -> (score: Double, matchedVIdx: [Int?], sims: [Double], firstVIdx: Int?, lastVIdx: Int?) {
            let m = bNorms.count
            let n = wEnd - wStart
            guard m > 0, n > 0 else { return (-1e9, Array(repeating: nil, count: m), Array(repeating: 0, count: m), nil, nil) }

            let cols = n + 1
            var dp = [Double](repeating: 0.0, count: (m + 1) * cols)
            var back = [UInt8](repeating: 0, count: (m + 1) * cols) // 0=diag, 1=up(skip Vision), 2=left(skip Verified)
            var simGrid = [Double](repeating: 0.0, count: m * n)

            for i in 1...m {
                dp[i * cols] = Double(i) * -0.85
                back[i * cols] = 1
            }

            for i in 1...m {
                let bn = bNorms[i - 1]
                for j in 1...n {
                    let vIdx = wStart + j - 1
                    let vn = vWords[vIdx].norm
                    let sim = wordSimilarity(bn, vn)
                    simGrid[(i - 1) * n + (j - 1)] = sim

                    let usedPen = usedMask[vIdx] ? -0.45 : 0.0
                    let pairScore: Double
                    if sim >= 0.999 {
                        pairScore = 2.2 + usedPen
                    } else if isSafeWordSub(bn, vn, sim) {
                        pairScore = 1.7 * sim + usedPen
                    } else if sim >= 0.40 {
                        pairScore = 0.4 * sim - 0.5 + usedPen
                    } else {
                        pairScore = -1.2
                    }

                    let diag = dp[(i - 1) * cols + (j - 1)] + pairScore
                    let up = dp[(i - 1) * cols + j] - 0.85
                    let left = dp[i * cols + (j - 1)] - 0.75

                    if diag >= up && diag >= left {
                        dp[i * cols + j] = diag
                        back[i * cols + j] = 0
                    } else if up >= left {
                        dp[i * cols + j] = up
                        back[i * cols + j] = 1
                    } else {
                        dp[i * cols + j] = left
                        back[i * cols + j] = 2
                    }
                }
            }

            var bestJ = 0
            var bestScore = dp[m * cols]
            for j in 1...n {
                if dp[m * cols + j] > bestScore {
                    bestScore = dp[m * cols + j]
                    bestJ = j
                }
            }

            var matched = [Int?](repeating: nil, count: m)
            var sims = [Double](repeating: 0.0, count: m)
            var ci = m
            var cj = bestJ
            var firstV: Int? = nil
            var lastV: Int? = nil
            while ci > 0 {
                if cj == 0 {
                    ci -= 1
                    continue
                }
                let step = back[ci * cols + cj]
                if step == 0 {
                    let vIdx = wStart + cj - 1
                    matched[ci - 1] = vIdx
                    sims[ci - 1] = simGrid[(ci - 1) * n + (cj - 1)]
                    firstV = vIdx
                    if lastV == nil { lastV = vIdx }
                    ci -= 1
                    cj -= 1
                } else if step == 1 {
                    ci -= 1
                } else {
                    cj -= 1
                }
            }

            if let lep = lastEndPos, let fv = firstV, fv >= lep, fv <= lep + 8 {
                bestScore += 0.18
            }
            return (bestScore, matched, sims, firstV, lastV)
        }

        for band in nonEmptyBands {
            let m = band.count
            let bNorms = band.map { normAr($0.w) }

            var votes: [Int: Double] = [:]
            for (k, bn) in bNorms.enumerated() where !bn.isEmpty {
                if let positions = normToIndices[bn] {
                    let w = (bn.count >= 4 ? 1.6 : 0.8) / Double(max(1, min(positions.count, 10)))
                    for p in positions {
                        let cStart = max(0, p - k)
                        votes[cStart, default: 0.0] += w
                    }
                }
            }
            if votes.count < 3 || m <= 3 {
                for (k, bn) in bNorms.enumerated() where bn.count >= 3 {
                    for (p, vw) in vWords.enumerated() where !vw.norm.isEmpty {
                        let sim = wordSimilarity(bn, vw.norm)
                        if sim >= 0.65 {
                            let cStart = max(0, p - k)
                            votes[cStart, default: 0.0] += sim * 0.6
                        }
                    }
                }
            }

            // Cluster nearby start positions (within +-2)
            let sortedVotes = votes.sorted { $0.value > $1.value }
            var candStarts: [Int] = []
            for (pos, _) in sortedVotes {
                if !candStarts.contains(where: { abs($0 - pos) <= 2 }) {
                    candStarts.append(pos)
                    if candStarts.count >= 18 { break }
                }
            }
            if let lep = lastEndPos, lep < vWords.count,
               !candStarts.contains(where: { abs($0 - lep) <= 2 }) {
                candStarts.append(lep)
            }

            var bestWin: (score: Double, matchedVIdx: [Int?], sims: [Double], firstVIdx: Int?, lastVIdx: Int?)?
            for cStart in candStarts {
                let wStart = max(0, cStart - 3)
                let wEnd = min(vWords.count, cStart + m + max(5, m / 2))
                guard wStart < wEnd else { continue }
                let res = dpAlign(bNorms: bNorms, wStart: wStart, wEnd: wEnd)
                if bestWin == nil || res.score > bestWin!.score {
                    bestWin = res
                }
            }

            guard let win = bestWin else {
                for tok in band {
                    result.append(PDFWordToken(
                        i: result.count, w: tok.w, sentence: tok.sentence, surrounding: tok.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                }
                continue
            }

            let matchedIndices = win.matchedVIdx
            let sims = win.sims
            let strongCount = (0..<m).filter { matchedIndices[$0] != nil && sims[$0] >= 0.65 }.count
            let exactOrNearCount = (0..<m).filter { matchedIndices[$0] != nil && sims[$0] >= 0.80 }.count
            let matchedSims = (0..<m).compactMap { matchedIndices[$0] != nil ? sims[$0] : nil }
            let avgSim = matchedSims.isEmpty ? 0.0 : matchedSims.reduce(0, +) / Double(matchedSims.count)

            let accepted: Bool
            if m >= 4 {
                accepted = strongCount >= 2 && (Double(strongCount) / Double(m)) >= 0.35
            } else if m == 3 {
                accepted = strongCount >= 2
            } else if m == 2 {
                accepted = strongCount >= 2 || (exactOrNearCount >= 1 && matchedSims.count == 2 && avgSim >= 0.65)
            } else {
                accepted = matchedIndices[0] != nil && sims[0] >= 0.80 && !usedMask[matchedIndices[0]!]
            }

            guard accepted else {
                for tok in band {
                    result.append(PDFWordToken(
                        i: result.count, w: tok.w, sentence: tok.sentence, surrounding: tok.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                }
                continue
            }

            var maxMatchedJ: Int? = nil
            for j in matchedIndices.compactMap({ $0 }) {
                usedMask[j] = true
                if maxMatchedJ == nil || j > maxMatchedJ! { maxMatchedJ = j }
            }
            if let maxJ = maxMatchedJ {
                lastEndPos = maxJ + 1
            }

            // Nearest matched context inside the band for any unmatched Vision token
            func nearestVerified(for idx: Int) -> VerifiedWord? {
                var bestD = Int.max
                var bestVW: VerifiedWord?
                for k in 0..<m {
                    if let j = matchedIndices[k] {
                        let d = abs(k - idx)
                        if d < bestD {
                            bestD = d
                            bestVW = vWords[j]
                        }
                    }
                }
                return bestVW
            }

            for i in 0..<m {
                let tok = band[i]
                if let j = matchedIndices[i] {
                    let vw = vWords[j]
                    let sim = sims[i]
                    let tightlyFlanked = i > 0 && (i + 1) < m
                        && matchedIndices[i - 1] == j - 1
                        && matchedIndices[i + 1] == j + 1
                        && sims[i - 1] >= 0.75
                        && sims[i + 1] >= 0.75
                    let shouldReplace = isSafeWordSub(bNorms[i], vw.norm, sim) || (tightlyFlanked && sim >= 0.35)
                    let finalWord = shouldReplace ? vw.word : tok.w
                    result.append(PDFWordToken(
                        i: result.count, w: finalWord, sentence: vw.sentence, surrounding: vw.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                } else {
                    let fb = nearestVerified(for: i)
                    result.append(PDFWordToken(
                        i: result.count, w: tok.w, sentence: fb?.sentence ?? tok.sentence,
                        surrounding: fb?.surrounding ?? tok.surrounding,
                        x: tok.x, y: tok.y, width: tok.width, height: tok.height
                    ))
                }
            }
        }
        return result
    }

    // MARK: - Context & Arabic String Helpers

    private static let stopChars = CharacterSet(charactersIn: ".؟!؛\n")

    static func contextWindow(
        lines: [String],
        lineIdx: Int,
        lineStr: String,
        wordRange: Range<String.Index>
    ) -> (sentence: String, surrounding: String) {
        // Primary sentence boundary within current line (.؟!؛\n)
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
        // Trim secondary commentary/ayah clause boundaries (e.g. "، ﴿..." or " — " or "، ١-") so unrelated
        // trailing fragments from the preceding clause on the same physical line are excluded.
        let primaryStart = s
        let primaryEnd = e
        func nextNonSpace(after idx: String.Index) -> String.Index {
            var j = idx
            while j < primaryEnd && lineStr[j].isWhitespace { j = lineStr.index(after: j) }
            return j
        }
        var scan = wordRange.lowerBound
        while scan > primaryStart {
            let prev = lineStr.index(before: scan)
            let ch = lineStr[prev]
            if ch == "،" {
                let after = nextNonSpace(after: lineStr.index(after: prev))
                if after <= wordRange.lowerBound, after < primaryEnd {
                    let c = lineStr[after]
                    let isVerse = (c == "﴿" || c == "{")
                    let isNumbered = (c >= "0" && c <= "9") || (c >= "٠" && c <= "٩")
                    if isVerse || isNumbered {
                        s = after
                        break
                    }
                }
            } else if (ch == "—" || ch == "–"), prev > primaryStart {
                let after = nextNonSpace(after: lineStr.index(after: prev))
                if after <= wordRange.lowerBound {
                    s = after
                    break
                }
            }
            scan = prev
        }
        var scanFwd = wordRange.upperBound
        while scanFwd < primaryEnd {
            let ch = lineStr[scanFwd]
            if ch == "،" {
                let after = nextNonSpace(after: lineStr.index(after: scanFwd))
                if after < primaryEnd {
                    let c = lineStr[after]
                    if c == "﴿" || c == "{" || (c >= "0" && c <= "9") || (c >= "٠" && c <= "٩") {
                        e = lineStr.index(after: scanFwd)
                        break
                    }
                }
            }
            scanFwd = lineStr.index(after: scanFwd)
        }

        var sentence = String(lineStr[s..<e]).trimmingCharacters(in: .whitespacesAndNewlines)
        if sentence.count < 18 {
            let primary = String(lineStr[primaryStart..<primaryEnd]).trimmingCharacters(in: .whitespacesAndNewlines)
            sentence = primary.count >= 18 ? primary : lineStr.trimmingCharacters(in: .whitespacesAndNewlines)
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
            return (0x0621...0x064A).contains(v) || v == 0x0671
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
