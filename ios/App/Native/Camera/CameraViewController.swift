import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

enum CameraMode: String, CaseIterable {
    case food, barcode, label
    var title: String { switch self { case .food: "Food"; case .barcode: "Barcode"; case .label: "Label" } }
    var hint: String {
        switch self {
        case .food: "Fit the whole meal in view"
        case .barcode: "Point at the barcode"
        case .label: "Fit the Nutrition Facts in the frame"
        }
    }
}

struct CameraOptions {
    var mode: CameraMode = .food
    var modes: [CameraMode] = CameraMode.allCases
    var maxPhotos = 5
    /// Set when logging for a day picked by hand.
    var day: String?
    var dayLabel: String?
    /// Open the photo library right away.
    var library = false
    /// One barcode for a form that is already open.
    var only = false
}

enum CameraOutcome {
    case closed
    /// Photos ready to send, already shrunk and free of location data.
    case photos([Data], mode: CameraMode, note: String?)
    case barcode(String)
    /// The person would rather log another way: "describe", "search" or "manual".
    case instead(String)
}

/// Food, barcodes and nutrition labels, all in one camera.
@MainActor
final class CameraModel: ObservableObject {
    enum Access { case ready, ask, denied, unavailable }

    @Published var mode: CameraMode
    @Published var access: Access = .ready
    @Published var flash = false
    @Published var steps: [CGFloat] = [1]
    @Published var zoom: CGFloat = 1
    @Published var shots: [Data] = []
    @Published var collecting = false
    @Published var note = ""
    @Published var busy = false
    @Published var problem: String?
    @Published var picking = false
    @Published var interrupted = false
    @Published var focusPoint: CGPoint?

    let options: CameraOptions
    let camera = CameraSession.shared
    private let finish: (CameraOutcome) -> Void
    private var done = false
    #if targetEnvironment(simulator)
    /// The Simulator has no camera. Show a sample photo so everything around it can be tried.
    static let sample = Bundle.main.url(forResource: "public/brand/photos/scan-bowl", withExtension: "jpg").flatMap { try? Data(contentsOf: $0) }
    #endif

    init(_ options: CameraOptions, finish: @escaping (CameraOutcome) -> Void) {
        self.options = options
        self.finish = finish
        mode = options.modes.contains(options.mode) ? options.mode : options.modes.first ?? .barcode
    }

    func start() {
        if options.library { picking = true }
        #if targetEnvironment(simulator)
        if UserDefaults.standard.string(forKey: "PECameraAccess") == "denied" { access = .denied; return }
        if UserDefaults.standard.string(forKey: "PECameraAccess") == "ask" { access = .ask; return }
        steps = [0.5, 1, 2]
        simulateCode()
        #else
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: run()
        case .notDetermined: access = .ask
        default: access = .denied
        }
        #endif
    }

    private func run() {
        guard CameraSession.hasCamera else { access = .unavailable; return }
        access = .ready
        camera.onReady = { [weak self] in self?.steps = $0; self?.zoom = 1 }
        camera.onCode = { [weak self] code in self?.found(code) }
        camera.onInterruption = { [weak self] in self?.interrupted = $0 }
        camera.start(barcodes: mode == .barcode)
    }

    func ask() {
        #if targetEnvironment(simulator)
        access = .ready
        #else
        AVCaptureDevice.requestAccess(for: .video) { ok in
            Task { @MainActor in if ok { self.run() } else { self.access = .denied } }
        }
        #endif
    }

    /// Back from Settings, where access may have been switched on.
    func recheck() {
        #if !targetEnvironment(simulator)
        if access == .denied, AVCaptureDevice.authorizationStatus(for: .video) == .authorized { run() }
        #endif
    }

    private func end(_ outcome: CameraOutcome) {
        guard !done else { return }
        done = true
        camera.stop()
        finish(outcome)
    }

    func close() { end(.closed) }
    func instead(_ way: String) { end(.instead(way)) }

    func found(_ code: String) {
        guard mode == .barcode else { return }
        Haptics.play("success")
        end(.barcode(code))
    }

    #if targetEnvironment(simulator)
    private func simulateCode() {
        guard mode == .barcode, let code = UserDefaults.standard.string(forKey: "PEBarcode") else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.found(code) }
    }
    #endif

    func select(_ next: CameraMode) {
        guard next != mode else { return }
        Haptics.play("select")
        mode = next
        problem = nil
        collecting = false
        shots = []
        // The light may be on from the mode being left, where setFlash no longer applies.
        if flash { flash = false; camera.torch(false) }
        camera.setBarcodes(next == .barcode)
        #if targetEnvironment(simulator)
        simulateCode()
        #endif
    }

    func setFlash(_ on: Bool) {
        flash = on
        if mode != .food { camera.torch(on) }
    }

    func setZoom(_ value: CGFloat, animated: Bool = true) {
        zoom = min(max(value, steps.first ?? 1), 10)
        camera.setZoom(zoom, animated: animated)
    }

    func shoot() {
        guard !busy, mode != .barcode else { return }
        guard shots.count < options.maxPhotos else { problem = "That's the most photos for one meal."; return }
        busy = true
        problem = nil
        Haptics.play("light")
        #if targetEnvironment(simulator)
        took(Self.sample)
        #else
        camera.takePhoto(flash: mode == .food && flash ? .on : .off) { [weak self] in self?.took($0) }
        #endif
    }

    private func took(_ data: Data?) {
        guard let data else {
            busy = false
            problem = "That photo didn't come out. Please try again."
            return
        }
        prepare([data]) { ready in
            self.busy = false
            guard let photo = ready.first else { self.problem = "That photo didn't come out. Please try again."; return }
            self.shots.append(photo)
            // More angles only when asked for; otherwise the first shot is the scan.
            if !self.collecting { self.send() }
        }
    }

    private func prepare(_ photos: [Data], _ then: @escaping ([Data]) -> Void) {
        let label = mode == .label
        let most = options.maxPhotos
        DispatchQueue.global(qos: .userInitiated).async {
            let out = photos.compactMap { label ? PhotoFile.label($0) : PhotoFile.food($0, count: most) }
            DispatchQueue.main.async { then(out) }
        }
    }

    func picked(_ results: [PHPickerResult]) {
        picking = false
        guard !results.isEmpty else { return }
        busy = true
        let group = DispatchGroup()
        var found = [Int: Data]()
        for (i, r) in results.enumerated() {
            group.enter()
            r.itemProvider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                DispatchQueue.main.async {
                    if let data { found[i] = data }
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) {
            self.prepare(found.sorted { $0.key < $1.key }.map(\.value)) { ready in
                self.busy = false
                guard !ready.isEmpty else { self.problem = "That photo couldn't be opened. Try another one."; return }
                self.shots += ready.prefix(self.options.maxPhotos - self.shots.count)
                if !self.collecting { self.send() }
            }
        }
    }

    func send() {
        guard !shots.isEmpty else { return }
        Haptics.play("success")
        end(.photos(shots, mode: mode, note: note.isEmpty ? nil : note))
    }
}

final class CameraViewController: UIHostingController<CameraScreen> {
    init(options: CameraOptions, finish: @escaping (CameraOutcome) -> Void) {
        super.init(rootView: CameraScreen(model: CameraModel(options, finish: finish)))
        modalPresentationStyle = .fullScreen
        modalTransitionStyle = .crossDissolve
        overrideUserInterfaceStyle = .dark
    }

    @MainActor required dynamic init?(coder: NSCoder) { fatalError("not used") }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
}

/// The live picture. Holds the preview layer, so taps can be turned into focus points.
struct CameraPreview: UIViewRepresentable {
    final class Preview: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var video: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    let onTap: (CGPoint, CGPoint) -> Void

    func makeUIView(context: Context) -> Preview {
        let v = Preview()
        v.video.session = CameraSession.shared.session
        v.video.videoGravity = .resizeAspectFill
        v.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped)))
        return v
    }

    func updateUIView(_ view: Preview, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onTap) }

    final class Coordinator: NSObject {
        let onTap: (CGPoint, CGPoint) -> Void
        init(_ onTap: @escaping (CGPoint, CGPoint) -> Void) { self.onTap = onTap }
        @objc func tapped(_ g: UITapGestureRecognizer) {
            guard let v = g.view as? Preview else { return }
            let p = g.location(in: v)
            onTap(p, v.video.captureDevicePointConverted(fromLayerPoint: p))
        }
    }
}

struct PhotoPicker: UIViewControllerRepresentable {
    let limit: Int
    let done: ([PHPickerResult]) -> Void

    func makeUIViewController(context: Context) -> PHPickerViewController {
        // Runs outside the app: only the chosen photos are ever shared with us.
        var c = PHPickerConfiguration()
        c.filter = .images
        c.selectionLimit = limit
        c.preferredAssetRepresentationMode = .compatible
        let vc = PHPickerViewController(configuration: c)
        vc.delegate = context.coordinator
        return vc
    }

    func updateUIViewController(_ vc: PHPickerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(done) }

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let done: ([PHPickerResult]) -> Void
        init(_ done: @escaping ([PHPickerResult]) -> Void) { self.done = done }
        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) { done(results) }
    }
}
