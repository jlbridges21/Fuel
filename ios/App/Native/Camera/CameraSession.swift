import AVFoundation
import UIKit

/**
 The capture hardware. Set up ahead of time so opening is quick, but it only
 runs (and only shows the green dot) while the camera screen is on.
 */
final class CameraSession: NSObject {
    static let shared = CameraSession()

    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "com.pointandeat.camera")
    private let photoOutput = AVCapturePhotoOutput()
    private let codes = AVCaptureMetadataOutput()
    private var device: AVCaptureDevice?
    private var ready = false
    private var capture: ((Data?) -> Void)?
    private var lastCode: (value: String, times: Int) = ("", 0)

    var onCode: ((String) -> Void)?
    /// Called on the main thread after setup, with the zoom steps this phone's lenses offer.
    var onReady: (([CGFloat]) -> Void)?
    var onInterruption: ((Bool) -> Void)?

    static var hasCamera: Bool { AVCaptureDevice.default(for: .video) != nil }
    private static let codeTypes: [AVMetadataObject.ObjectType] = [.ean13, .ean8, .upce, .code128, .itf14]

    /// Safe to call early; does nothing until camera access has been given.
    func prepare() {
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { return }
        queue.async { self.configure() }
    }

    private func configure() {
        guard !ready else { return }
        // The virtual cameras switch between lenses by themselves as you zoom.
        let found = AVCaptureDevice.DiscoverySession(deviceTypes: [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera], mediaType: .video, position: .back).devices
        guard let camera = found.first, let input = try? AVCaptureDeviceInput(device: camera) else { return }
        session.beginConfiguration()
        session.sessionPreset = .photo
        if session.canAddInput(input) { session.addInput(input) }
        if session.canAddOutput(photoOutput) {
            session.addOutput(photoOutput)
            photoOutput.maxPhotoQualityPrioritization = .balanced
            if photoOutput.isResponsiveCaptureSupported { photoOutput.isResponsiveCaptureEnabled = true }
        }
        if session.canAddOutput(codes) {
            session.addOutput(codes)
            codes.setMetadataObjectsDelegate(self, queue: .main)
        }
        session.commitConfiguration()
        device = camera
        ready = true
        for (name, on) in [(AVCaptureSession.wasInterruptedNotification, true), (AVCaptureSession.interruptionEndedNotification, false)] {
            NotificationCenter.default.addObserver(forName: name, object: session, queue: .main) { [weak self] _ in self?.onInterruption?(on) }
        }
    }

    func start(barcodes: Bool) {
        queue.async {
            self.configure()
            guard self.ready else { return }
            self.apply(barcodes: barcodes)
            self.reset()
            if !self.session.isRunning { self.session.startRunning() }
            let steps = self.steps
            DispatchQueue.main.async { self.onReady?(steps) }
        }
    }

    /// Fully off: the sensor stops and the light goes out.
    func stop() {
        onCode = nil
        onReady = nil
        onInterruption = nil
        queue.async {
            self.torch(false)
            if self.session.isRunning { self.session.stopRunning() }
        }
    }

    func setBarcodes(_ on: Bool) {
        queue.async { self.apply(barcodes: on) }
    }

    private func apply(barcodes: Bool) {
        lastCode = ("", 0)
        codes.metadataObjectTypes = barcodes ? Self.codeTypes.filter(codes.availableMetadataObjectTypes.contains) : []
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        if device.isAutoFocusRangeRestrictionSupported { device.autoFocusRangeRestriction = barcodes ? .near : .none }
        device.unlockForConfiguration()
    }

    // MARK: Lenses and zoom

    /// What the camera calls 1x depends on its widest lens; people expect 1x to be the main one.
    private var base: CGFloat {
        guard let device, device.constituentDevices.contains(where: { $0.deviceType == .builtInUltraWideCamera }), let first = device.virtualDeviceSwitchOverVideoZoomFactors.first else { return 1 }
        return CGFloat(truncating: first)
    }

    private var steps: [CGFloat] {
        guard let device else { return [1] }
        let lenses = [1] + device.virtualDeviceSwitchOverVideoZoomFactors.map { CGFloat(truncating: $0) }
        var out = lenses.map { $0 / base }
        if !out.contains(2) { out.append(2) }
        return out.sorted()
    }

    var zoom: CGFloat { (device?.videoZoomFactor ?? 1) / base }

    func setZoom(_ value: CGFloat, animated: Bool) {
        queue.async {
            guard let d = self.device, (try? d.lockForConfiguration()) != nil else { return }
            let factor = min(max(value * self.base, d.minAvailableVideoZoomFactor), min(d.maxAvailableVideoZoomFactor, 10 * self.base))
            if animated { d.ramp(toVideoZoomFactor: factor, withRate: 12) } else { d.videoZoomFactor = factor }
            d.unlockForConfiguration()
        }
    }

    private func reset() {
        guard let d = device, (try? d.lockForConfiguration()) != nil else { return }
        d.videoZoomFactor = min(max(base, d.minAvailableVideoZoomFactor), d.maxAvailableVideoZoomFactor)
        if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
        if d.isExposureModeSupported(.continuousAutoExposure) { d.exposureMode = .continuousAutoExposure }
        d.unlockForConfiguration()
    }

    func focus(at point: CGPoint) {
        queue.async {
            guard let d = self.device, (try? d.lockForConfiguration()) != nil else { return }
            if d.isFocusPointOfInterestSupported { d.focusPointOfInterest = point; d.focusMode = .autoFocus }
            if d.isExposurePointOfInterestSupported { d.exposurePointOfInterest = point; d.exposureMode = .continuousAutoExposure }
            d.unlockForConfiguration()
        }
    }

    // MARK: Light

    var hasFlash: Bool { device?.hasFlash ?? false }

    /// Barcodes and labels need steady light rather than a flash.
    func torch(_ on: Bool) {
        guard let d = device, d.hasTorch, (try? d.lockForConfiguration()) != nil else { return }
        d.torchMode = on ? .on : .off
        d.unlockForConfiguration()
    }

    // MARK: Photos

    func takePhoto(flash: AVCaptureDevice.FlashMode, _ done: @escaping (Data?) -> Void) {
        queue.async {
            guard self.session.isRunning, self.capture == nil else { return DispatchQueue.main.async { done(nil) } }
            self.capture = done
            let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
            settings.photoQualityPrioritization = .balanced
            if self.photoOutput.supportedFlashModes.contains(flash) { settings.flashMode = flash }
            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }
}

extension CameraSession: AVCapturePhotoCaptureDelegate, AVCaptureMetadataOutputObjectsDelegate {
    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let data = error == nil ? photo.fileDataRepresentation() : nil
        queue.async {
            let done = self.capture
            self.capture = nil
            DispatchQueue.main.async { done?(data) }
        }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard let code = objects.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first else { return }
        // The same number twice in a row: a blurry read can produce a wrong one.
        lastCode = code == lastCode.value ? (code, lastCode.times + 1) : (code, 1)
        if lastCode.times == 2 { onCode?(code) }
    }
}
