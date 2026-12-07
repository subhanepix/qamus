import SwiftUI

/// Cohesive Liquid Glass & Scholarly Craft design tokens for all native macOS panels,
/// HUDs, popovers, and inspector cards. Mirrors `redesign/style.css` across Auto/Light,
/// Dark, and Manuscript (Sepia) appearances.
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

    /// Imperial Lapis (light/manuscript) / Sky-Lapis (dark)
    var accent: Color {
        switch mode {
        case .dark: return Self.skyLapis
        case .light, .manuscript: return Self.imperialLapis
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsSkyLapis : Self.nsImperialLapis
        })
        }
    }

    /// Illuminated Saffron
    var goldHighlight: Color {
        switch mode {
        case .dark: return Self.moonlitGold
        case .light, .manuscript: return Self.illuminatedSaffron
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsMoonlitGold : Self.nsIlluminatedSaffron
        })
        }
    }

    /// Botanical Emerald
    var emeraldKnown: Color {
        switch mode {
        case .dark: return Self.darkEmerald
        case .light, .manuscript: return Self.lightEmerald
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsDarkEmerald : Self.nsLightEmerald
        })
        }
    }

    /// Deep Indigo-Amethyst for morphological/syntactic particles
    var amethystGrammar: Color {
        switch mode {
        case .dark: return Self.darkAmethyst
        case .light, .manuscript: return Self.lightAmethyst
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsDarkAmethyst : Self.nsLightAmethyst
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
        case .manuscript: return Self.sepiaPanelTint
        case .light: return Self.alabasterPanelTint
        case .dark: return Self.obsidianPanelTint
        case .system: return Color(nsColor: .init(name: nil) { ap in
            ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? Self.nsObsidianPanelTint : Self.nsAlabasterPanelTint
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
            return AnyShapeStyle(Color(red: 0.94, green: 0.93, blue: 0.90).opacity(min(1, opacity + 0.25)))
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
            return AnyShapeStyle(Color(red: 0x17 / 255, green: 0x18 / 255, blue: 0x1C / 255))
        case .system:
            return AnyShapeStyle(Color(nsColor: .init(name: nil) { ap in
                ap.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                    ? NSColor(srgbRed: 0x17 / 255, green: 0x18 / 255, blue: 0x1C / 255, alpha: 1)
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

    private static let imperialLapis = Color(red: 0x1D / 255, green: 0x5C / 255, blue: 0x96 / 255)
    private static let skyLapis = Color(red: 0x6C / 255, green: 0xB0 / 255, blue: 0xEF / 255)
    private static let illuminatedSaffron = Color(red: 0xA6 / 255, green: 0x68 / 255, blue: 0x04 / 255)
    private static let moonlitGold = Color(red: 0xEB / 255, green: 0xB7 / 255, blue: 0x4B / 255)
    private static let lightEmerald = Color(red: 0x1C / 255, green: 0x76 / 255, blue: 0x53 / 255)
    private static let darkEmerald = Color(red: 0x5E / 255, green: 0xC4 / 255, blue: 0x97 / 255)
    private static let lightAmethyst = Color(red: 0x1D / 255, green: 0x5C / 255, blue: 0x96 / 255)
    private static let darkAmethyst = Color(red: 0x6C / 255, green: 0xB0 / 255, blue: 0xEF / 255)

    private static let sepiaMuted = Color(red: 0x6C / 255, green: 0x5F / 255, blue: 0x4C / 255)
    private static let sepiaPanelTint = Color(red: 0xEC / 255, green: 0xE2 / 255, blue: 0xCF / 255).opacity(0.75)
    private static let alabasterPanelTint = Color(red: 0xF3 / 255, green: 0xF2 / 255, blue: 0xEE / 255).opacity(0.65)
    private static let obsidianPanelTint = Color(red: 0x14 / 255, green: 0x15 / 255, blue: 0x19 / 255).opacity(0.72)

    private static let nsImperialLapis = NSColor(srgbRed: 0x1D / 255, green: 0x5C / 255, blue: 0x96 / 255, alpha: 1)
    private static let nsSkyLapis = NSColor(srgbRed: 0x6C / 255, green: 0xB0 / 255, blue: 0xEF / 255, alpha: 1)
    private static let nsIlluminatedSaffron = NSColor(srgbRed: 0xA6 / 255, green: 0x68 / 255, blue: 0x04 / 255, alpha: 1)
    private static let nsMoonlitGold = NSColor(srgbRed: 0xEB / 255, green: 0xB7 / 255, blue: 0x4B / 255, alpha: 1)
    private static let nsLightEmerald = NSColor(srgbRed: 0x1C / 255, green: 0x76 / 255, blue: 0x53 / 255, alpha: 1)
    private static let nsDarkEmerald = NSColor(srgbRed: 0x5E / 255, green: 0xC4 / 255, blue: 0x97 / 255, alpha: 1)
    private static let nsLightAmethyst = NSColor(srgbRed: 0x1D / 255, green: 0x5C / 255, blue: 0x96 / 255, alpha: 1)
    private static let nsDarkAmethyst = NSColor(srgbRed: 0x6C / 255, green: 0xB0 / 255, blue: 0xEF / 255, alpha: 1)
    private static let nsAlabasterPanelTint = NSColor(srgbRed: 0xF3 / 255, green: 0xF2 / 255, blue: 0xEE / 255, alpha: 0.65)
    private static let nsObsidianPanelTint = NSColor(srgbRed: 0x14 / 255, green: 0x15 / 255, blue: 0x19 / 255, alpha: 0.72)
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
