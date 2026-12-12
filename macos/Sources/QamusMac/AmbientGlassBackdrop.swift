import AppKit
import SwiftUI

// MARK: - Unified Full-Bleed Window Chrome

/// Configures the hosting `NSWindow` for macOS 26/27 full-bleed Liquid Glass aesthetics:
/// transparent titlebar, hidden title text, full-size content view, and unified toolbar.
struct WindowChromeConfigurator: NSViewRepresentable {
    func makeNSView(context: Context) -> ChromeConfiguratorNSView {
        ChromeConfiguratorNSView(frame: .zero)
    }

    func updateNSView(_ nsView: ChromeConfiguratorNSView, context: Context) {
        nsView.configureWindowIfNeeded()
    }

    final class ChromeConfiguratorNSView: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            configureWindowIfNeeded()
        }

        func configureWindowIfNeeded() {
            guard let window else { return }
            if !window.styleMask.contains(.fullSizeContentView) {
                window.styleMask.insert(.fullSizeContentView)
            }
            window.titlebarAppearsTransparent = true
            window.titleVisibility = .hidden
            window.toolbarStyle = .unified
            window.isOpaque = false
            window.backgroundColor = .clear
            window.isMovableByWindowBackground = false
        }
    }
}

// MARK: - Native AppKit Vibrancy Surface

struct VisualEffectSurface: NSViewRepresentable {
    var material: NSVisualEffectView.Material = .sidebar
    var blendingMode: NSVisualEffectView.BlendingMode = .behindWindow
    var state: NSVisualEffectView.State = .followsWindowActiveState

    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.material = material
        view.blendingMode = blendingMode
        view.state = state
        return view
    }

    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {
        if nsView.material != material { nsView.material = material }
        if nsView.blendingMode != blendingMode { nsView.blendingMode = blendingMode }
        if nsView.state != state { nsView.state = state }
    }
}

// MARK: - Full App Shell Backdrop Composition

/// The window behind the web view: one flat page colour, and real `.sidebar` vibrancy in the
/// left 248pt. Colours match `--bg` in `redesign/tokens.css`, so there is no flash while the page loads.
struct AppShellBackdrop: View {
    let theme: NativeTheme
    let isDesk: Bool
    @Environment(\.colorScheme) private var systemScheme

    private var stageCanvasColor: Color {
        if theme.mode == .manuscript { return Color(red: 0xF8 / 255, green: 0xF1 / 255, blue: 0xE4 / 255) }
        return theme.resolvedIsDark(systemScheme)
            ? Color(red: 0x18 / 255, green: 0x18 / 255, blue: 0x18 / 255)
            : .white
    }

    var body: some View {
        ZStack(alignment: .leading) {
            stageCanvasColor
                .ignoresSafeArea()

            if isDesk {
                ZStack {
                    VisualEffectSurface(material: .sidebar, blendingMode: .behindWindow)
                    if theme.mode == .manuscript {
                        theme.panelTint
                    }
                }
                .frame(width: 248)
                .ignoresSafeArea()
            }
        }
        .themedColorScheme(theme)
    }
}
