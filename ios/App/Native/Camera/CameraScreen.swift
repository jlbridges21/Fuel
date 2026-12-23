import SwiftUI

struct CameraScreen: View {
    @StateObject var model: CameraModel
    @State private var writing = false
    @State private var pinchStart: CGFloat?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase

    init(model: CameraModel) { _model = StateObject(wrappedValue: model) }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if model.access == .ready { live } else { AccessPanel(model: model) }
        }
        .preferredColorScheme(.dark)
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .onAppear { model.start() }
        .onChange(of: phase) { _, now in if now == .active { model.recheck() } }
        .sheet(isPresented: $model.picking) {
            PhotoPicker(limit: model.mode == .label ? 1 : max(1, model.options.maxPhotos - model.shots.count)) { model.picked($0) }.ignoresSafeArea()
        }
        .sheet(isPresented: $writing) { NoteSheet(note: $model.note).presentationDetents([.height(260), .medium]).presentationDragIndicator(.visible) }
    }

    private var live: some View {
        ZStack {
            picture.ignoresSafeArea()
            FrameGuide(mode: model.mode).allowsHitTesting(false).accessibilityHidden(true)
            if let p = model.focusPoint { FocusRing().position(p).ignoresSafeArea().allowsHitTesting(false) }
            VStack(spacing: 0) {
                topBar
                if let day = model.options.dayLabel {
                    Text("Logging for \(day)").font(.footnote.weight(.semibold)).padding(.horizontal, 12).padding(.vertical, 6).background(.black.opacity(0.45), in: .capsule).padding(.top, 8)
                }
                Spacer(minLength: 0)
                message
                bottomBar
            }
            .foregroundStyle(.white)
            if model.busy { ProgressView().controlSize(.large).tint(.white).accessibilityLabel("Working on your photo") }
        }
    }

    @ViewBuilder private var picture: some View {
        #if targetEnvironment(simulator)
        GeometryReader { g in
            if let data = CameraModel.sample, let image = UIImage(data: data) {
                Image(uiImage: image).resizable().scaledToFill().scaleEffect(max(model.zoom, 1)).frame(width: g.size.width, height: g.size.height).clipped()
            }
        }
        .contentShape(.rect)
        .onTapGesture { p in focus(p, CGPoint(x: 0.5, y: 0.5)) }
        .gesture(pinch)
        .accessibilityHidden(true)
        #else
        CameraPreview { p, device in focus(p, device) }
            .simultaneousGesture(pinch)
            .accessibilityElement()
            .accessibilityLabel("Camera view")
        #endif
    }

    private var pinch: some Gesture {
        MagnifyGesture()
            .onChanged { v in
                let start = pinchStart ?? model.zoom
                pinchStart = start
                model.setZoom(start * v.magnification, animated: false)
            }
            .onEnded { _ in pinchStart = nil }
    }

    private func focus(_ point: CGPoint, _ device: CGPoint) {
        model.camera.focus(at: device)
        model.focusPoint = point
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { if model.focusPoint == point { model.focusPoint = nil } }
    }

    // MARK: Controls

    private var topBar: some View {
        HStack {
            RoundButton(icon: "xmark", label: "Close camera") { model.close() }
            Spacer()
            RoundButton(icon: model.flash ? "bolt.fill" : "bolt.slash", label: model.mode == .food ? "Flash" : "Light", on: model.flash) { model.setFlash(!model.flash) }
                .accessibilityValue(model.flash ? "On" : "Off")
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
    }

    private var message: some View {
        Group {
            if model.interrupted { Text("The camera is being used by another app.") } else if let p = model.problem { Text(p) } else if model.collecting, !model.shots.isEmpty { Text("\(model.shots.count) of \(model.options.maxPhotos) photos. Add another angle or send.") } else { Text(model.mode.hint) }
        }
        .font(.subheadline.weight(.medium))
        .multilineTextAlignment(.center)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(.black.opacity(0.45), in: .rect(cornerRadius: 18))
        .padding(.horizontal, 24)
        .padding(.bottom, 14)
    }

    private var bottomBar: some View {
        VStack(spacing: 14) {
            if model.steps.count > 1 { zoomBar }
            if model.mode == .food { extras }
            HStack {
                RoundButton(icon: "photo.on.rectangle", label: "Choose from your photos", size: 52) { model.picking = true }
                    .opacity(model.mode == .barcode ? 0 : 1)
                    .disabled(model.mode == .barcode)
                Spacer()
                if model.mode == .barcode {
                    Button("Type the number") { model.instead("barcode") }
                        .font(.body.weight(.semibold)).frame(minHeight: 76).contentShape(.rect)
                } else { Shutter(disabled: model.busy) { model.shoot() } }
                Spacer()
                if model.collecting, !model.shots.isEmpty {
                    Button { model.send() } label: {
                        Image(systemName: "arrow.up").font(.title2.weight(.bold)).frame(width: 52, height: 52).background(Color(uiColor: Brand.gradient[1]), in: .circle)
                    }
                    .accessibilityLabel("Send \(model.shots.count) photo\(model.shots.count == 1 ? "" : "s")")
                } else { Color.clear.frame(width: 52, height: 52) }
            }
            .padding(.horizontal, 28)
            if model.options.modes.count > 1 { modes }
        }
        .padding(.bottom, 10)
        .padding(.top, 14)
        .background(LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .top, endPoint: .center).ignoresSafeArea())
    }

    private static func number(_ v: CGFloat) -> String { Double(v).formatted(.number.precision(.fractionLength(0...1))) }

    private var zoomBar: some View {
        let current: CGFloat? = model.steps.last { $0 <= model.zoom + 0.01 }
        return HStack(spacing: 4) {
            ForEach(model.steps, id: \.self) { step in zoomStep(step, on: step == current) }
        }
        .dynamicTypeSize(...DynamicTypeSize.large)
    }

    private func zoomStep(_ step: CGFloat, on: Bool) -> some View {
                Button { model.setZoom(step) } label: {
                    Text(on ? Self.number(model.zoom) + "×" : Self.number(step))
                        .font(.footnote.weight(.bold)).monospacedDigit()
                        .foregroundStyle(on ? .yellow : .white)
                        .frame(width: on ? 38 : 30, height: on ? 38 : 30)
                        .background(.black.opacity(0.45), in: .circle)
                        .frame(width: 44, height: 44)
                        .contentShape(.rect)
                }
                .accessibilityLabel("Zoom \(Self.number(step))×")
                .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var extras: some View {
        HStack(spacing: 10) {
            Chip(icon: model.collecting ? "square.stack.3d.up.fill" : "square.stack.3d.up", title: "More angles", on: model.collecting) {
                Haptics.play("select")
                model.collecting.toggle()
                if !model.collecting { model.shots = [] }
            }
            Chip(icon: model.note.isEmpty ? "square.and.pencil" : "checkmark", title: model.note.isEmpty ? "Add note" : "Note added", on: !model.note.isEmpty) { writing = true }
        }
    }

    private var modes: some View {
        HStack(spacing: 4) {
            ForEach(model.options.modes, id: \.self) { m in
                Button { withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { model.select(m) } } label: {
                    Text(m.title).font(.subheadline.weight(.semibold))
                        .foregroundStyle(m == model.mode ? .black : .white)
                        .padding(.horizontal, 18)
                        .frame(minHeight: 44)
                        .background(m == model.mode ? Color.white : .clear, in: .capsule)
                        .contentShape(.capsule)
                }
                .accessibilityAddTraits(m == model.mode ? .isSelected : [])
            }
        }
        .padding(4)
        .background(.black.opacity(0.45), in: .capsule)
    }
}

private struct RoundButton: View {
    let icon: String, label: String
    var on = false
    var size: CGFloat = 44
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: size * 0.4, weight: .semibold)).foregroundStyle(on ? .yellow : .white).frame(width: size, height: size).background(.black.opacity(0.45), in: .circle)
        }
        .accessibilityLabel(label)
    }
}

private struct Chip: View {
    let icon: String, title: String, on: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(title, systemImage: icon).font(.footnote.weight(.semibold)).foregroundStyle(on ? .black : .white).padding(.horizontal, 14).frame(minHeight: 36).background(on ? AnyShapeStyle(.white) : AnyShapeStyle(.black.opacity(0.45)), in: .capsule).frame(minHeight: 44).contentShape(.rect)
        }
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

private struct Shutter: View {
    let disabled: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Circle().stroke(.white, lineWidth: 4).frame(width: 76, height: 76)
                Circle().fill(.white).frame(width: 62, height: 62)
            }
        }
        .buttonStyle(Pressed())
        .disabled(disabled)
        .accessibilityLabel("Take photo")
        .accessibilityIdentifier("shutter")
    }

    struct Pressed: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            configuration.label.scaleEffect(configuration.isPressed ? 0.92 : 1).animation(.snappy(duration: 0.15), value: configuration.isPressed)
        }
    }
}

/// The scan-frame corners from the Point & Eat mark, shaped for each mode.
private struct FrameGuide: View {
    let mode: CameraMode

    var body: some View {
        GeometryReader { g in
            let w = g.size.width - 48
            let size = switch mode { case .food: CGSize(width: w, height: min(w, g.size.height * 0.44)); case .barcode: CGSize(width: w, height: w * 0.5); case .label: CGSize(width: w * 0.86, height: min(w * 1.15, g.size.height * 0.48)) }
            Corners().stroke(.white.opacity(0.9), style: StrokeStyle(lineWidth: 5, lineCap: .round)).frame(width: size.width, height: size.height).position(x: g.size.width / 2, y: g.size.height * 0.36)
        }
    }

    struct Corners: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            let l: CGFloat = 34, c: CGFloat = 22
            for (x, y, dx, dy) in [(r.minX, r.minY, 1.0, 1.0), (r.maxX, r.minY, -1.0, 1.0), (r.maxX, r.maxY, -1.0, -1.0), (r.minX, r.maxY, 1.0, -1.0)] {
                p.move(to: CGPoint(x: x, y: y + dy * (c + l)))
                p.addLine(to: CGPoint(x: x, y: y + dy * c))
                p.addQuadCurve(to: CGPoint(x: x + dx * c, y: y), control: CGPoint(x: x, y: y))
                p.addLine(to: CGPoint(x: x + dx * (c + l), y: y))
            }
            return p
        }
    }
}

private struct FocusRing: View {
    @State private var small = false
    var body: some View {
        RoundedRectangle(cornerRadius: 10).stroke(.yellow, lineWidth: 1.5).frame(width: 72, height: 72).scaleEffect(small ? 1 : 1.3).onAppear { withAnimation(.snappy(duration: 0.2)) { small = true } }
    }
}

private struct NoteSheet: View {
    @Binding var note: String
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            TextField("Cooked in butter, ate about half…", text: $note, axis: .vertical)
                .lineLimit(3...6).focused($focused).padding(14).background(.quaternary, in: .rect(cornerRadius: 16)).padding(.horizontal, 20)
                .frame(maxHeight: .infinity, alignment: .top)
                .navigationTitle("Anything we can't see?").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
                .onAppear { focused = true }
        }
    }
}

/// Before asking for the camera, and when it's been turned off.
private struct AccessPanel: View {
    @ObservedObject var model: CameraModel
    @Environment(\.openURL) private var openURL

    private var asking: Bool { model.access == .ask }

    var body: some View {
        VStack(spacing: 0) {
            HStack { RoundButton(icon: "xmark", label: "Close camera") { model.close() }; Spacer() }.padding(.horizontal, 16).padding(.top, 8)
            ScrollView {
                VStack(spacing: 14) {
                    Image(systemName: "camera.viewfinder").font(.system(size: 60, weight: .light)).foregroundStyle(Color(uiColor: Brand.gradient[0])).accessibilityHidden(true)
                    Text(title).font(.title2.bold()).multilineTextAlignment(.center)
                    Text(detail).multilineTextAlignment(.center).foregroundStyle(.secondary)
                    if asking { big("Continue") { model.ask() } } else {
                        if model.access == .denied { big("Open Settings") { if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) } } }
                        VStack(spacing: 10) {
                            if model.mode != .barcode { other("Choose a photo", "photo.on.rectangle") { model.picking = true } }
                            if model.mode == .barcode { other("Type the barcode number", "number") { model.instead("barcode") } }
                            other("Describe it instead", "text.bubble") { model.instead("describe") }
                            other("Search foods", "magnifyingglass") { model.instead("search") }
                        }
                        .padding(.top, 6)
                    }
                }
                .padding(28)
                .frame(maxWidth: 460)
                .frame(maxWidth: .infinity)
                .containerRelativeFrame(.vertical, alignment: .center)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .foregroundStyle(.white)
    }

    private var title: String { switch model.access { case .ask: "Point. Snap. Eat."; case .denied: "Camera access is off"; default: "No camera available" } }
    private var detail: String {
        switch model.access {
        case .ask: "Point & Eat uses the camera to photograph meals and labels and to read barcodes. It's only on while this screen is open."
        case .denied: "To scan food, turn on Camera for Point & Eat in Settings. You can still log this another way."
        default: "This device's camera can't be used right now. You can still log this another way."
        }
    }

    private func big(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Text(title).font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 54).background(Color(uiColor: Brand.gradient[1]), in: .rect(cornerRadius: 18)) }.padding(.top, 10)
    }

    private func other(_ title: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Label(title, systemImage: icon).font(.body.weight(.medium)).frame(maxWidth: .infinity, minHeight: 50).background(.white.opacity(0.12), in: .rect(cornerRadius: 18)) }
    }
}
