import AppKit
import Metal
import MetalKit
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

// MARK: - Metal GPU Ambient Atmospheric Backdrop

/// Hardware-accelerated Metal shader rendering ultra-subtle architectural lighting
/// and archival fiber micro-grain behind Qamus's translucent panes.
struct MetalAmbientCanvas: NSViewRepresentable {
    let theme: NativeTheme
    @Environment(\.colorScheme) private var systemScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeNSView(context: Context) -> NSView {
        guard let device = MTLCreateSystemDefaultDevice(),
              let mtkView = context.coordinator.setupMetal(device: device) else {
            return NSHostingView(rootView: fallbackGradient)
        }
        context.coordinator.updateUniforms(
            mode: theme.mode,
            isDark: theme.resolvedIsDark(systemScheme),
            reduceMotion: reduceMotion
        )
        return mtkView
    }

    func updateNSView(_ nsView: NSView, context: Context) {
        guard let mtkView = nsView as? MTKView else { return }
        context.coordinator.updateUniforms(
            mode: theme.mode,
            isDark: theme.resolvedIsDark(systemScheme),
            reduceMotion: reduceMotion
        )
        if reduceMotion {
            mtkView.isPaused = true
            mtkView.enableSetNeedsDisplay = true
            mtkView.needsDisplay = true
        } else {
            context.coordinator.syncPlaybackState(for: mtkView)
        }
    }

    private var fallbackGradient: some View {
        let isDark = theme.resolvedIsDark(systemScheme)
        let colors: [Color] = {
            switch theme.mode {
            case .manuscript:
                return [Color(red: 0.95, green: 0.92, blue: 0.85), Color(red: 0.92, green: 0.87, blue: 0.77)]
            default:
                if isDark {
                    return [Color(red: 0.067, green: 0.071, blue: 0.082), Color(red: 0.086, green: 0.094, blue: 0.118)]
                }
                return [Color(red: 0.968, green: 0.961, blue: 0.941), Color(red: 0.949, green: 0.937, blue: 0.910)]
            }
        }()
        return LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    @MainActor
    final class Coordinator: NSObject, MTKViewDelegate {
        struct Uniforms {
            var resolution: SIMD2<Float>
            var time: Float
            var themeKind: Float // 0 = light, 1 = dark, 2 = manuscript
        }

        private var device: MTLDevice?
        private var commandQueue: MTLCommandQueue?
        private var pipelineState: MTLRenderPipelineState?
        private weak var mtkView: MTKView?
        private var hasObservers = false

        private var startTime = CACurrentMediaTime()
        private var themeKind: Float = 0
        private var reduceMotion = false

        deinit {
            NotificationCenter.default.removeObserver(self)
        }

        func setupMetal(device: MTLDevice) -> MTKView? {
            guard let queue = device.makeCommandQueue() else { return nil }
            let library: MTLLibrary
            do {
                library = try device.makeLibrary(source: Self.shaderSource, options: nil)
            } catch {
                return nil
            }
            guard let vertexFn = library.makeFunction(name: "ambientVertex"),
                  let fragmentFn = library.makeFunction(name: "ambientFragment") else {
                return nil
            }

            let desc = MTLRenderPipelineDescriptor()
            desc.vertexFunction = vertexFn
            desc.fragmentFunction = fragmentFn
            desc.colorAttachments[0].pixelFormat = .bgra8Unorm

            guard let pipeline = try? device.makeRenderPipelineState(descriptor: desc) else {
                return nil
            }

            self.device = device
            self.commandQueue = queue
            self.pipelineState = pipeline

            let view = MTKView(frame: .zero, device: device)
            view.colorPixelFormat = .bgra8Unorm
            view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
            view.framebufferOnly = true
            view.preferredFramesPerSecond = 60
            view.enableSetNeedsDisplay = false
            view.isPaused = false
            view.delegate = self
            view.wantsLayer = true
            view.layer?.isOpaque = false
            self.mtkView = view

            installWindowObservers()
            return view
        }

        func updateUniforms(mode: NativeTheme.ThemeMode, isDark: Bool, reduceMotion: Bool) {
            self.reduceMotion = reduceMotion
            switch mode {
            case .manuscript:
                self.themeKind = 2.0
            case .dark:
                self.themeKind = 1.0
            case .light:
                self.themeKind = 0.0
            case .system:
                self.themeKind = isDark ? 1.0 : 0.0
            }
        }

        func syncPlaybackState(for view: MTKView) {
            if reduceMotion {
                view.isPaused = true
                view.enableSetNeedsDisplay = true
                return
            }
            let occluded = view.window.map { !$0.occlusionState.contains(.visible) } ?? false
            view.enableSetNeedsDisplay = occluded
            view.isPaused = occluded
        }

        private func installWindowObservers() {
            guard !hasObservers else { return }
            hasObservers = true
            let nc = NotificationCenter.default
            let names: [Notification.Name] = [
                NSWindow.didChangeOcclusionStateNotification,
                NSWindow.didBecomeKeyNotification,
                NSWindow.didResignKeyNotification
            ]
            for name in names {
                nc.addObserver(self, selector: #selector(windowStateChanged(_:)), name: name, object: nil)
            }
        }

        @objc private func windowStateChanged(_ note: Notification) {
            guard let view = mtkView else { return }
            if let win = note.object as? NSWindow, let viewWin = view.window, win !== viewWin {
                return
            }
            syncPlaybackState(for: view)
        }

        func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {
            if reduceMotion {
                view.needsDisplay = true
            }
        }

        func draw(in view: MTKView) {
            guard let pipelineState,
                  let commandQueue,
                  let descriptor = view.currentRenderPassDescriptor,
                  let drawable = view.currentDrawable,
                  let commandBuffer = commandQueue.makeCommandBuffer(),
                  let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: descriptor) else {
                return
            }

            let elapsed = reduceMotion ? Float(0.0) : Float(CACurrentMediaTime() - startTime)
            var uniforms = Uniforms(
                resolution: SIMD2<Float>(Float(max(1, view.drawableSize.width)), Float(max(1, view.drawableSize.height))),
                time: elapsed,
                themeKind: themeKind
            )

            encoder.setRenderPipelineState(pipelineState)
            encoder.setFragmentBytes(&uniforms, length: MemoryLayout<Uniforms>.stride, index: 0)
            encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
            encoder.endEncoding()

            commandBuffer.present(drawable)
            commandBuffer.commit()
        }

        private static let shaderSource = """
        #include <metal_stdlib>
        using namespace metal;

        struct VertexOut {
            float4 position [[position]];
            float2 uv;
        };

        struct Uniforms {
            float2 resolution;
            float time;
            float themeKind;
        };

        vertex VertexOut ambientVertex(uint vid [[vertex_id]]) {
            // Full-screen triangle covering clip space cleanly without vertex buffers
            float2 pos[3] = {
                float2(-1.0, -1.0),
                float2( 3.0, -1.0),
                float2(-1.0,  3.0)
            };
            VertexOut out;
            out.position = float4(pos[vid], 0.0, 1.0);
            out.uv = pos[vid] * 0.5 + 0.5;
            return out;
        }

        inline float hash12(float2 p) {
            float3 p3 = fract(float3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
        }

        fragment float4 ambientFragment(VertexOut in [[stage_in]], constant Uniforms& u [[buffer(0)]]) {
            float2 uv = float2(in.uv.x, 1.0 - in.uv.y);
            float t = u.time * 0.16;

            // Three gently breathing optical atmospheric light lobes
            float2 lightA = float2(0.16 + 0.055 * sin(t), 0.14 + 0.04 * cos(t * 0.8));
            float2 lightB = float2(0.84 + 0.05 * cos(t * 0.7), 0.82 + 0.05 * sin(t * 0.9));
            float2 lightC = float2(0.54 + 0.06 * sin(t * 0.55 + 1.4), 0.28 + 0.045 * cos(t * 0.65));

            float dA = exp(-dot(uv - lightA, uv - lightA) * 2.1);
            float dB = exp(-dot(uv - lightB, uv - lightB) * 1.9);
            float dC = exp(-dot(uv - lightC, uv - lightC) * 2.5);

            float3 col;
            if (u.themeKind > 1.5) {
                // Manuscript (Candlelit Vellum)
                float3 base = mix(float3(0.942, 0.902, 0.816), float3(0.898, 0.838, 0.722), uv.y * 0.82 + uv.x * 0.18);
                col = base
                    + dA * float3(0.058, 0.042, 0.014)
                    + dB * float3(0.036, 0.022, 0.008)
                    + dC * float3(0.018, 0.024, 0.030);
            } else if (u.themeKind > 0.5) {
                // Obsidian Studio & Moonlit Lapis
                float3 base = mix(float3(0.051, 0.059, 0.078), float3(0.072, 0.084, 0.118), uv.y * 0.78 + uv.x * 0.22);
                col = base
                    + dA * float3(0.048, 0.082, 0.145)
                    + dB * float3(0.052, 0.036, 0.016)
                    + dC * float3(0.032, 0.026, 0.068);
            } else {
                // Warm Alabaster & Imperial Lapis
                float3 base = mix(float3(0.952, 0.941, 0.914), float3(0.922, 0.906, 0.868), uv.y * 0.78 + uv.x * 0.22);
                col = base
                    + dA * float3(0.022, 0.042, 0.068)
                    + dB * float3(0.046, 0.034, 0.012)
                    + dC * float3(0.030, 0.034, 0.040);
            }

            // Ultra-fine archival micro-grain to eliminate gradient banding & impart physical craft
            float grain = (hash12(uv * u.resolution) - 0.5) * (u.themeKind > 0.5 && u.themeKind < 1.5 ? 0.012 : 0.014);
            col = clamp(col + grain, 0.0, 1.0);
            return float4(col, 1.0);
        }
        """
    }
}

// MARK: - Full App Shell Backdrop Composition

/// Crisp Paper & Ink shell backdrop:
/// - Full-bleed opaque tonal canvas across the reading stage and inspector (zero animated blobs)
/// - Authentic edge-to-edge macOS `.sidebar` vibrancy strictly inside the left 248pt sidebar strip.
struct AppShellBackdrop: View {
    let theme: NativeTheme
    let isDesk: Bool
    @Environment(\.colorScheme) private var systemScheme

    private var stageCanvasColor: Color {
        switch theme.mode {
        case .manuscript:
            return Color(red: 0xF4 / 255, green: 0xED / 255, blue: 0xE0 / 255)
        case .light:
            return Color(red: 0xFA / 255, green: 0xF9 / 255, blue: 0xF6 / 255)
        case .dark:
            return Color(red: 0x11 / 255, green: 0x12 / 255, blue: 0x15 / 255)
        case .system:
            return theme.resolvedIsDark(systemScheme)
                ? Color(red: 0x11 / 255, green: 0x12 / 255, blue: 0x15 / 255)
                : Color(red: 0xFA / 255, green: 0xF9 / 255, blue: 0xF6 / 255)
        }
    }

    var body: some View {
        ZStack(alignment: .leading) {
            stageCanvasColor
                .ignoresSafeArea()

            if isDesk {
                HStack(spacing: 0) {
                    ZStack(alignment: .trailing) {
                        VisualEffectSurface(material: .sidebar, blendingMode: .behindWindow)
                        theme.panelTint.opacity(theme.mode == .manuscript ? 0.65 : 0.45)
                        Rectangle()
                            .fill(theme.stroke(0.14))
                            .frame(width: 0.5)
                    }
                    .frame(width: 248)
                    Spacer(minLength: 0)
                }
                .ignoresSafeArea()
            }
        }
        .themedColorScheme(theme)
    }
}
