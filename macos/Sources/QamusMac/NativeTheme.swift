import SwiftUI

/// Look of the native SwiftUI panels (Context & Grammar inspector, its settings popover, the Desk's OCR status strip).
///
/// `.standard` reproduces the original look exactly (system colors, teal accent). `.jelly` mirrors the Desk's optional
/// Jelly web theme (redesign/theme-jelly.css): warm paper, white cards with a faint ink edge, cobalt accent, pastel chips,
/// a yellow call-to-action and a quick press. It is chosen by `WebBridgeController.nativeTheme` and only applies while the
/// Desk's Appearance is set to Jelly. To remove Jelly, delete `.jelly` and make every call site use the standard values.
struct NativeTheme: Equatable, Sendable {
    let isJelly: Bool

    static let standard = NativeTheme(isJelly: false)
    static let jelly = NativeTheme(isJelly: true)

    private func pick<T>(_ standard: T, _ jelly: T) -> T { isJelly ? jelly : standard }

    // Jelly palette (same values as theme-jelly.css)
    private static let jPanel = Color(red: 0xFB / 255, green: 0xF9 / 255, blue: 0xF4 / 255)
    private static let jSurface2 = Color(red: 0xF2 / 255, green: 0xEF / 255, blue: 0xE8 / 255)
    private static let jInk = Color(red: 0x2A / 255, green: 0x27 / 255, blue: 0x23 / 255)
    private static let jInk2 = Color(red: 0x4D / 255, green: 0x49 / 255, blue: 0x43 / 255)
    private static let jEdge = jInk.opacity(0.13)
    private static let jAccent = Color(red: 0x35 / 255, green: 0x54 / 255, blue: 0xF5 / 255)
    private static let jYellow = Color(red: 0xF6 / 255, green: 0xDC / 255, blue: 0x84 / 255)
    private static let jLavender = Color(red: 0xD2 / 255, green: 0xC9 / 255, blue: 0xF0 / 255)

    /// Jelly is a light-only look; the standard look follows the system.
    var colorScheme: ColorScheme? { pick(nil, .light) }

    // MARK: Colors
    var accent: Color { pick(.teal, Self.jAccent) }
    var sectionLabel: Color { pick(.secondary, Self.jInk2) }
    var panelBackground: AnyShapeStyle { pick(AnyShapeStyle(.background), AnyShapeStyle(Self.jPanel)) }

    /// Small inset wells (line preview, argument rows). Standard: `.quaternary.opacity(o)`.
    func well(_ opacity: Double) -> AnyShapeStyle {
        pick(AnyShapeStyle(.quaternary.opacity(opacity)), AnyShapeStyle(Self.jSurface2))
    }
    /// Top-level cards. Standard: `.quaternary.opacity(o)`; Jelly: white.
    func card(_ opacity: Double) -> AnyShapeStyle {
        pick(AnyShapeStyle(.quaternary.opacity(opacity)), AnyShapeStyle(Color.white))
    }
    /// Card outlines. Standard: `Color.secondary.opacity(o)`.
    func stroke(_ opacity: Double) -> Color { pick(Color.secondary.opacity(opacity), Self.jEdge) }

    /// The active-line card. Standard: teal wash + teal outline.
    var activeCardFill: Color { pick(Color.teal.opacity(0.06), .white) }
    var activeCardStroke: Color { pick(Color.teal.opacity(0.26), Self.jEdge) }

    /// Chip behind the clicked word (yellow highlighter in Jelly).
    var wordChip: Color { pick(Color.teal.opacity(0.16), Self.jYellow) }
    /// Particle chips under "Acting on it".
    var particleChip: Color { pick(Color.teal.opacity(0.14), Self.jLavender) }
    var particleText: Color { pick(.teal, Self.jInk) }
    /// The clicked word inside the active line.
    var lineHighlightText: Color { pick(.teal, Self.jInk) }
    var lineHighlightBackground: Color { pick(Color.teal.opacity(0.16), Self.jYellow) }
    /// Root label and roots list.
    var rootText: Color { pick(.teal, Self.jAccent) }
    /// The OCR / verification status strip.
    var statusBanner: Color { pick(Color.teal.opacity(0.08), Self.jYellow.opacity(0.55)) }
    /// The "Immediate context" card. Standard: `Color.secondary.opacity(o)`; Jelly: white.
    func plainCard(_ opacity: Double) -> AnyShapeStyle {
        pick(AnyShapeStyle(Color.secondary.opacity(opacity)), AnyShapeStyle(Color.white))
    }

    // MARK: Shape
    /// Outer card corner (standard passes its own value through).
    func cardCorner(_ r: CGFloat) -> CGFloat { pick(r, 14) }
    /// Inner element corner.
    func innerCorner(_ r: CGFloat) -> CGFloat { pick(r, 6) }
    var cardShadow: Color { pick(.clear, Self.jInk.opacity(0.06)) }

    // MARK: Type
    var headlineFont: Font { pick(.headline, .system(size: 13, weight: .heavy)) }
    var sectionLabelWeight: Font.Weight { pick(.bold, .heavy) }
}

private struct NativeThemeKey: EnvironmentKey {
    static let defaultValue = NativeTheme.standard
}

extension EnvironmentValues {
    var nativeTheme: NativeTheme {
        get { self[NativeThemeKey.self] }
        set { self[NativeThemeKey.self] = newValue }
    }
}

// MARK: - Buttons

/// Jelly's call-to-action: a yellow chip with ink text, a faint ink edge and a quick press.
struct JellyProminentButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.caption.weight(.bold))
            .foregroundStyle(Color(red: 0x11 / 255, green: 0x11 / 255, blue: 0x11 / 255))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(
                RoundedRectangle(cornerRadius: 5)
                    .fill(Color(red: 0xF6 / 255, green: 0xDC / 255, blue: 0x84 / 255)
                        .opacity(configuration.isPressed ? 0.85 : 1))
            )
            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color.black.opacity(0.13), lineWidth: 1))
            .shadow(color: Color.black.opacity(0.06), radius: 1, y: 1)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(isEnabled ? 1 : 0.5)
            .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.12), value: configuration.isPressed)
    }
}

/// Jelly's secondary button: white chip with an ink edge and a quick press.
struct JellyBorderedButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(Color(red: 0x2A / 255, green: 0x27 / 255, blue: 0x23 / 255))
            .padding(.horizontal, 6)
            .padding(.vertical, 3)
            .background(RoundedRectangle(cornerRadius: 5).fill(configuration.isPressed ? Color(white: 0.96) : .white))
            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color.black.opacity(0.13), lineWidth: 1))
            .shadow(color: Color.black.opacity(0.05), radius: 1, y: 1)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(isEnabled ? 1 : 0.5)
            .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.12), value: configuration.isPressed)
    }
}

extension View {
    /// Standard: `.borderedProminent` tinted teal (unchanged). Jelly: the yellow call-to-action.
    @ViewBuilder
    func themedProminentButton(_ theme: NativeTheme) -> some View {
        if theme.isJelly {
            buttonStyle(JellyProminentButtonStyle())
        } else {
            buttonStyle(.borderedProminent).tint(.teal)
        }
    }

    /// Standard: `.bordered` (unchanged). Jelly: white chip with an ink edge.
    @ViewBuilder
    func themedBorderedButton(_ theme: NativeTheme) -> some View {
        if theme.isJelly {
            buttonStyle(JellyBorderedButtonStyle())
        } else {
            buttonStyle(.bordered)
        }
    }

    /// Applies Jelly's light-only scheme; leaves the standard look following the system.
    @ViewBuilder
    func themedColorScheme(_ theme: NativeTheme) -> some View {
        if let scheme = theme.colorScheme {
            environment(\.colorScheme, scheme)
        } else {
            self
        }
    }
}
