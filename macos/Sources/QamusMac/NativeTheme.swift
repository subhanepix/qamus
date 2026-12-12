import SwiftUI

/// Colours and corners for the native panels. Mirrors `redesign/tokens.css` in light, dark and sepia:
/// neutral surfaces, with colour only for the selected word, known words and problems.
struct NativeTheme: Equatable, Sendable {
    enum ThemeMode: String, Equatable, Sendable {
        case system
        case light
        case dark
        case manuscript
    }

    let mode: ThemeMode

    static let system = NativeTheme(mode: .system)
    static let light = NativeTheme(mode: .light)
    static let dark = NativeTheme(mode: .dark)
    static let manuscript = NativeTheme(mode: .manuscript)

    static func from(deskTheme: String) -> NativeTheme {
        switch deskTheme.lowercased() {
        case "light":
            return .light
        case "dark":
            return .dark
        case "sepia", "manuscript":
            return .manuscript
        default:
            // Including "system" and legacy "jelly"
            return .system
        }
    }

    var colorScheme: ColorScheme? {
        switch mode {
        case .system: return nil
        case .light, .manuscript: return .light
        case .dark: return .dark
        }
    }

    func resolvedIsDark(_ systemScheme: ColorScheme) -> Bool {
        switch mode {
        case .system: return systemScheme == .dark
        case .light, .manuscript: return false
        case .dark: return true
        }
    }

    // MARK: - Brand & Semantic Palette

    /// Main buttons and emphasis: near-black on light, near-white on dark (`--solid`)
    var accent: Color {
        switch mode {
        case .dark: return Self.inkDark
        case .light, .manuscript: return Self.inkLight
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsInkDark : Self.nsInkLight
        })
        }
    }

    /// Text on top of `accent` (`--solid-ink`)
    var onAccent: Color {
        switch mode {
        case .dark: return Self.inkLight
        case .light, .manuscript: return .white
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsInkLight : .white
        })
        }
    }

    /// The word you are on (`--mark-line`)
    var goldHighlight: Color {
        switch mode {
        case .dark: return Self.markDark
        case .light, .manuscript: return Self.markLight
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsMarkDark : Self.nsMarkLight
        })
        }
    }

    /// Known or saved (`--known`)
    var emeraldKnown: Color {
        switch mode {
        case .dark: return Self.knownDark
        case .light, .manuscript: return Self.knownLight
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsKnownDark : Self.nsKnownLight
        })
        }
    }

    /// Particles and grammar labels, quiet grey
    var amethystGrammar: Color {
        switch mode {
        case .dark: return Self.quietDark
        case .light, .manuscript: return Self.quietLight
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsQuietDark : Self.nsQuietLight
        })
        }
    }

    var sectionLabel: Color {
        switch mode {
        case .manuscript: return Self.sepiaMuted
        default: return .secondary
        }
    }

    var panelTint: Color {
        switch mode {
        case .manuscript: return Self.panelSepia
        case .light: return Self.panelLight
        case .dark: return Self.panelDark
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsPanelDark : Self.nsPanelLight
        })
        }
    }

    var panelBackground: AnyShapeStyle {
        AnyShapeStyle(panelTint)
    }

    func well(_ opacity: Double = 0.55) -> AnyShapeStyle {
        switch mode {
        case .manuscript:
            return AnyShapeStyle(Color(red: 0.90, green: 0.85, blue: 0.74).opacity(min(1, opacity + 0.15)))
        case .light:
            return AnyShapeStyle(Color(red: 0.94, green: 0.94, blue: 0.94).opacity(min(1, opacity + 0.25)))
        case .dark:
            return AnyShapeStyle(Color.white.opacity(0.055 * (0.6 + opacity)))
        case .system:
            return AnyShapeStyle(.quaternary.opacity(opacity))
        }
    }

    func card(_ opacity: Double = 0.65) -> AnyShapeStyle {
        switch mode {
        case .manuscript:
            return AnyShapeStyle(Color(red: 0xFB / 255, green: 0xF6 / 255, blue: 0xEB / 255))
        case .light:
            return AnyShapeStyle(Color.white)
        case .dark:
            return AnyShapeStyle(Color(red: 0x2A / 255, green: 0x2A / 255, blue: 0x2A / 255))
        case .system:
            return AnyShapeStyle(Color(nsColor: .init(name: nil) { ap in
                ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                    ? NSColor(srgbRed: 0x2A / 255, green: 0x2A / 255, blue: 0x2A / 255, alpha: 1)
                    : .white
            }))
        }
    }

    func stroke(_ opacity: Double = 0.14) -> Color {
        switch mode {
        case .manuscript:
            return Color(red: 0.28, green: 0.21, blue: 0.13).opacity(opacity)
        case .dark:
            return Color.white.opacity(opacity * 0.85)
        case .light, .system:
            return Color.primary.opacity(opacity * 0.72)
        }
    }

    var activeCardFill: AnyShapeStyle {
        card(0.75)
    }

    var activeCardStroke: Color {
        accent.opacity(0.28)
    }

    var wordChip: Color {
        goldHighlight.opacity(0.24)
    }

    var particleChip: Color {
        amethystGrammar.opacity(0.13)
    }

    var particleText: Color {
        amethystGrammar
    }

    var lineHighlightText: Color {
        .primary
    }

    var lineHighlightBackground: Color {
        goldHighlight.opacity(0.28)
    }

    var rootText: Color {
        accent
    }

    var statusBanner: Color {
        accent.opacity(0.10)
    }

    func plainCard(_ opacity: Double = 0.5) -> AnyShapeStyle {
        card(opacity)
    }

    // MARK: - Concentric Geometry & Typography

    let outerCorner: CGFloat = 12
    let cardCorner: CGFloat = 10
    let innerCorner: CGFloat = 6

    func cardCorner(_ proposed: CGFloat) -> CGFloat { max(proposed, cardCorner) }
    func innerCorner(_ proposed: CGFloat) -> CGFloat { max(proposed, innerCorner) }

    var cardShadow: Color {
        switch mode {
        case .dark: return Color.black.opacity(0.32)
        default: return Color.black.opacity(0.055)
        }
    }

    var headlineFont: Font { .system(size: 13.5, weight: .semibold, design: .default) }
    var sectionLabelWeight: Font.Weight { .semibold }

    // MARK: - Palette Constants

    private static let inkLight = Color(red: 0x1F / 255, green: 0x1F / 255, blue: 0x1F / 255)
    private static let inkDark = Color(red: 0xEC / 255, green: 0xEC / 255, blue: 0xEC / 255)
    private static let markLight = Color(red: 0xB2 / 255, green: 0x7A / 255, blue: 0x00 / 255)
    private static let markDark = Color(red: 0xD9 / 255, green: 0xA5 / 255, blue: 0x3A / 255)
    private static let knownLight = Color(red: 0x1D / 255, green: 0x73 / 255, blue: 0x48 / 255)
    private static let knownDark = Color(red: 0x69 / 255, green: 0xC5 / 255, blue: 0x96 / 255)
    private static let quietLight = Color(red: 0x5C / 255, green: 0x5C / 255, blue: 0x5C / 255)
    private static let quietDark = Color(red: 0xB4 / 255, green: 0xB4 / 255, blue: 0xB4 / 255)

    private static let sepiaMuted = Color(red: 0x6C / 255, green: 0x5F / 255, blue: 0x4C / 255)
    private static let panelSepia = Color(red: 0xEF / 255, green: 0xE6 / 255, blue: 0xD5 / 255).opacity(0.75)
    private static let panelLight = Color(red: 0xF6 / 255, green: 0xF6 / 255, blue: 0xF6 / 255).opacity(0.65)
    private static let panelDark = Color(red: 0x20 / 255, green: 0x20 / 255, blue: 0x20 / 255).opacity(0.72)

    private static let nsInkLight = NSColor(srgbRed: 0x1F / 255, green: 0x1F / 255, blue: 0x1F / 255, alpha: 1)
    private static let nsInkDark = NSColor(srgbRed: 0xEC / 255, green: 0xEC / 255, blue: 0xEC / 255, alpha: 1)
    private static let nsMarkLight = NSColor(srgbRed: 0xB2 / 255, green: 0x7A / 255, blue: 0x00 / 255, alpha: 1)
    private static let nsMarkDark = NSColor(srgbRed: 0xD9 / 255, green: 0xA5 / 255, blue: 0x3A / 255, alpha: 1)
    private static let nsKnownLight = NSColor(srgbRed: 0x1D / 255, green: 0x73 / 255, blue: 0x48 / 255, alpha: 1)
    private static let nsKnownDark = NSColor(srgbRed: 0x69 / 255, green: 0xC5 / 255, blue: 0x96 / 255, alpha: 1)
    private static let nsQuietLight = NSColor(srgbRed: 0x5C / 255, green: 0x5C / 255, blue: 0x5C / 255, alpha: 1)
    private static let nsQuietDark = NSColor(srgbRed: 0xB4 / 255, green: 0xB4 / 255, blue: 0xB4 / 255, alpha: 1)
    private static let nsPanelLight = NSColor(srgbRed: 0xF6 / 255, green: 0xF6 / 255, blue: 0xF6 / 255, alpha: 0.65)
    private static let nsPanelDark = NSColor(srgbRed: 0x20 / 255, green: 0x20 / 255, blue: 0x20 / 255, alpha: 0.72)
}

private struct NativeThemeKey: EnvironmentKey {
    static let defaultValue = NativeTheme.system
}

extension EnvironmentValues {
    var nativeTheme: NativeTheme {
        get { self[NativeThemeKey.self] }
        set { self[NativeThemeKey.self] = newValue }
    }
}

// MARK: - Concentric Cards & Liquid Glass Controls

struct LiquidCardModifier: ViewModifier {
    let theme: NativeTheme
    let cornerRadius: CGFloat
    let strokeColor: Color?

    func body(content: Content) -> some View {
        content
            .background(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(theme.card())
            )
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(strokeColor ?? theme.stroke(0.14), lineWidth: 1)
            )
    }
}

extension View {
    func liquidCard(_ theme: NativeTheme, cornerRadius: CGFloat = 10, stroke: Color? = nil) -> some View {
        modifier(LiquidCardModifier(theme: theme, cornerRadius: cornerRadius, strokeColor: stroke))
    }

    @ViewBuilder
    func themedProminentButton(_ theme: NativeTheme) -> some View {
        buttonStyle(.borderedProminent)
            .tint(theme.accent)
            .foregroundStyle(theme.onAccent)
    }

    @ViewBuilder
    func themedBorderedButton(_ theme: NativeTheme) -> some View {
        buttonStyle(.bordered)
    }

    @ViewBuilder
    func themedColorScheme(_ theme: NativeTheme) -> some View {
        if let scheme = theme.colorScheme {
            environment(\.colorScheme, scheme)
        } else {
            self
        }
    }
}
