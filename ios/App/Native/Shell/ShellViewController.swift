import UIKit
import WebKit

/**
 The app's one window: the pages, with native navigation around them.

 The pages are a web view with a single history. This controller makes moving
 through it look and feel like UINavigationController: it photographs the
 screen being left, then animates the photo and the live page together. Going
 back can follow the finger, using the photo taken on the way in.
 */
final class ShellViewController: UIViewController, PageChannelDelegate, UIGestureRecognizerDelegate {
    static private(set) weak var current: ShellViewController?

    let pages = AppViewController()
    private(set) var channel: PageChannel!
    private let tabBar = TabBarView()
    private let refresher = UIRefreshControl()
    private let heroFill = UIView()
    private var web: WKWebView { pages.webView! }

    /// Photos of the screens behind this one, by history position.
    private var behind: [Int: UIView] = [:]
    private var position = 0
    private var depth = 0
    private var activeTab: String?
    private var coverCount = 0
    private var keyboardUp = false

    /// A screen change waiting for the page to finish drawing.
    private var pending: (move: PageMove, photo: UIView?)?
    private var fallback: DispatchWorkItem?
    private var finger: (photo: UIView, shade: UIView)?
    private var finishedByFinger: UIView?
    private lazy var backSwipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swiped))

    override func viewDidLoad() {
        super.viewDidLoad()
        Self.current = self
        view.backgroundColor = Brand.background
        view.clipsToBounds = true
        addChild(pages)
        view.addSubview(pages.view)
        pages.didMove(toParent: self)

        channel = PageChannel(webView: web)
        channel.delegate = self

        let scroll = web.scrollView
        scroll.bounces = true
        scroll.alwaysBounceVertical = true
        heroFill.backgroundColor = Brand.hero
        heroFill.isHidden = true
        heroFill.isUserInteractionEnabled = false
        scroll.insertSubview(heroFill, at: 0)
        refresher.addAction(UIAction { [weak self] _ in self?.channel.send("refresh") }, for: .valueChanged)

        backSwipe.edges = .left
        backSwipe.delegate = self
        view.addGestureRecognizer(backSwipe)
        scroll.panGestureRecognizer.require(toFail: backSwipe)

        tabBar.alpha = 0
        tabBar.isHidden = true
        tabBar.onSelect = { [weak self] path in
            guard let self else { return }
            if path == self.activeTab { self.scrollToTop() } else { self.channel.send("tab", ["path": path]) }
        }
        tabBar.onLog = { [weak self] in self?.channel.send("log") }
        view.addSubview(tabBar)

        for (name, up) in [(UIResponder.keyboardWillShowNotification, true), (UIResponder.keyboardWillHideNotification, false)] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.keyboardUp = up
                self?.updateTabBar()
            }
        }
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (me: ShellViewController, _) in me.behind.removeAll() }
        registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (me: ShellViewController, _) in
            me.behind.removeAll()
            me.web.evaluateJavaScript(TextSize.script)
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        AppLinks.shellAppeared()
    }

    // MARK: Camera

    func openCamera(_ wanted: CameraOptions) {
        guard let context = AppContext.load(), !(presentedViewController is CameraViewController) else { return }
        var options = wanted
        options.maxPhotos = context.maxPhotos
        options.modes = wanted.only ? [wanted.mode] : CameraMode.allCases.filter { $0 == .barcode || ($0 == .food ? context.photo : context.label) }
        web.endEditing(true)
        let camera = CameraViewController(options: options) { [weak self] outcome in self?.cameraFinished(outcome, options, context) }
        if presentedViewController != nil { dismiss(animated: false) }
        present(camera, animated: true)
    }

    private func cameraFinished(_ outcome: CameraOutcome, _ options: CameraOptions, _ context: AppContext) {
        dismiss(animated: true)
        switch outcome {
        case .closed: channel.send("camera", ["result": "closed"])
        case .barcode(let code): channel.send("camera", ["result": "barcode", "code": code])
        case .instead(let way): channel.send("camera", ["result": way])
        case .photos(let photos, let mode, let note):
            let scan = QueuedScan(userId: context.userId, kind: mode == .label ? "label" : "photo", zone: context.zone, localDate: options.day, description: note, photos: photos.count)
            do {
                try ScanQueue.shared.add(scan, photos: photos)
                channel.send("camera", ["result": "sent", "id": scan.id, "date": scan.localDate])
            } catch {
                channel.send("camera", ["result": "problem"])
            }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if web.transform.isIdentity { web.frame = view.bounds }
        let h = tabBar.height(safeBottom: view.safeAreaInsets.bottom)
        tabBar.frame = CGRect(x: 0, y: view.bounds.height - h, width: view.bounds.width, height: h)
        heroFill.frame = CGRect(x: 0, y: -1000, width: view.bounds.width, height: 1000)
        // The page draws under the status bar, so bring the spinner below it.
        refresher.layer.sublayerTransform = CATransform3DMakeTranslation(0, view.safeAreaInsets.top - 2, 0)
    }

    override var childForStatusBarStyle: UIViewController? { pages }
    override var childForStatusBarHidden: UIViewController? { pages }
    override var preferredStatusBarStyle: UIStatusBarStyle { pages.preferredStatusBarStyle }

    // MARK: Moving between screens

    func pageWillMove(_ move: PageMove) {
        settle()
        let byFinger = finishedByFinger
        finishedByFinger = nil
        defer {
            position = move.to
            depth = move.depth
            activeTab = move.tab
            configure(for: move)
        }
        if move.kind == .none { return }

        var photo: UIView?
        if let byFinger {
            // Already animated: keep the photo in place until the page underneath matches it.
            photo = byFinger
        } else if move.kind == .tab, let shot = web.snapshotView(afterScreenUpdates: false) {
            // The tab bar stays put and shows the new tab right away.
            shot.frame = web.frame
            view.insertSubview(shot, belowSubview: tabBar)
            photo = shot
        } else if let shot = view.snapshotView(afterScreenUpdates: false) {
            shot.frame = view.bounds
            view.addSubview(shot)
            photo = shot
        }
        if move.kind == .tab || move.to <= move.from || move.depth == 0 { behind = behind.filter { $0.key < move.to && move.depth > 0 } }
        pending = (move, photo)
        self.byFinger = byFinger != nil
        let work = DispatchWorkItem { [weak self] in self?.pageReady() }
        fallback = work
        // Never leave a photo on screen because a page got stuck.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8, execute: work)
    }
    private var byFinger = false

    func pageReady() {
        guard let (move, photo) = pending else { return }
        pending = nil
        fallback?.cancel()
        guard let photo else { return }
        if byFinger || move.kind == .tab {
            // Tabs switch at once, as they do everywhere on iPhone.
            photo.removeFromSuperview()
            return
        }
        let slide = !UIAccessibility.isReduceMotionEnabled && (move.kind == .push || move.kind == .pop)
        guard slide else {
            if move.kind == .push { keep(photo, at: move.from) }
            UIView.animate(withDuration: 0.2, delay: 0, options: [.curveEaseOut, .allowUserInteraction]) { photo.alpha = 0 } completion: { _ in
                photo.removeFromSuperview()
                photo.alpha = 1
            }
            return
        }

        let width = view.bounds.width
        let shade = makeShade()
        let push = move.kind == .push
        if push { view.insertSubview(photo, belowSubview: web) }
        // Coming back, the tab bar arrives with its screen.
        let bar = !push && !tabBar.isHidden ? tabBar : nil
        bar?.transform = CGAffineTransform(translationX: -width * 0.3, y: 0)
        shade.frame = view.bounds
        view.insertSubview(shade, belowSubview: push ? web : photo)
        let front: UIView = push ? web : photo
        addEdgeShadow(front)
        web.transform = CGAffineTransform(translationX: push ? width : -width * 0.3, y: 0)
        shade.alpha = push ? 0 : 1

        let animator = UIViewPropertyAnimator(duration: 0.42, dampingRatio: 1)
        animator.addAnimations {
            self.web.transform = .identity
            bar?.transform = .identity
            photo.transform = CGAffineTransform(translationX: push ? -width * 0.3 : width, y: 0)
            shade.alpha = push ? 1 : 0
        }
        animator.addCompletion { [weak self] _ in
            photo.removeFromSuperview()
            photo.transform = .identity
            shade.removeFromSuperview()
            front.layer.shadowOpacity = 0
            if push { self?.keep(photo, at: move.from) }
            self?.running = nil
        }
        running = animator
        animator.startAnimation()
    }

    private var running: UIViewPropertyAnimator?

    /// Jump to the end of anything still moving before starting something new.
    private func settle() {
        if pending != nil { pageReady() }
        if let running, running.state == .active {
            running.stopAnimation(false)
            running.finishAnimation(at: .end)
        }
    }

    private func keep(_ photo: UIView, at index: Int) {
        behind[index] = photo
        // Deep stacks are rare; don't hold on to every screen.
        for old in behind.keys.sorted().dropLast(6) { behind[old] = nil }
    }

    private func makeShade() -> UIView {
        let v = UIView()
        v.backgroundColor = UIColor.black.withAlphaComponent(0.12)
        v.isUserInteractionEnabled = false
        return v
    }

    private func addEdgeShadow(_ v: UIView) {
        v.layer.shadowColor = UIColor.black.cgColor
        v.layer.shadowOpacity = 0.18
        v.layer.shadowRadius = 12
        v.layer.shadowOffset = .zero
        v.layer.shadowPath = UIBezierPath(rect: v.bounds).cgPath
    }

    // MARK: Swiping back

    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        gesture !== backSwipe || (depth > 0 && coverCount == 0 && pending == nil && running == nil && presentedViewController == nil)
    }

    @objc private func swiped(_ g: UIScreenEdgePanGestureRecognizer) {
        let width = view.bounds.width
        let x = max(0, g.translation(in: view).x)
        switch g.state {
        case .began:
            let photo = behind[position - 1] ?? blank()
            photo.frame = view.bounds
            let shade = makeShade()
            shade.frame = view.bounds
            view.insertSubview(photo, belowSubview: web)
            view.insertSubview(shade, belowSubview: web)
            addEdgeShadow(web)
            finger = (photo, shade)
            follow(0, width)
        case .changed: follow(x, width)
        case .ended, .cancelled, .failed:
            let speed = g.velocity(in: view).x
            let back = g.state == .ended && (speed > 500 || (x > width * 0.4 && speed > -200))
            letGo(back: back, x: x, speed: speed, width: width)
        default: break
        }
    }

    private func follow(_ x: CGFloat, _ width: CGFloat) {
        guard let finger else { return }
        web.transform = CGAffineTransform(translationX: x, y: 0)
        finger.photo.transform = CGAffineTransform(translationX: -width * 0.3 * (1 - x / width), y: 0)
        finger.shade.alpha = 1 - x / width
    }

    private func letGo(back: Bool, x: CGFloat, speed: CGFloat, width: CGFloat) {
        guard let (photo, shade) = finger else { return }
        finger = nil
        let distance = max(back ? width - x : x, 1)
        let spring = UISpringTimingParameters(dampingRatio: 1, initialVelocity: CGVector(dx: min(abs(speed) / distance, 12), dy: 0))
        let animator = UIViewPropertyAnimator(duration: 0.34, timingParameters: spring)
        animator.addAnimations {
            self.web.transform = CGAffineTransform(translationX: back ? width : 0, y: 0)
            photo.transform = CGAffineTransform(translationX: back ? 0 : -width * 0.3, y: 0)
            shade.alpha = back ? 0 : 1
        }
        animator.addCompletion { [weak self] _ in
            guard let self else { return }
            self.running = nil
            shade.removeFromSuperview()
            photo.transform = .identity
            self.web.layer.shadowOpacity = 0
            if back {
                self.view.addSubview(photo)
                self.web.transform = .identity
                self.finishedByFinger = photo
                self.behind[self.position - 1] = nil
                self.channel.send("back")
                // The page didn't move after all: show it again.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self, weak photo] in
                    guard let self, let photo, self.finishedByFinger === photo else { return }
                    self.finishedByFinger = nil
                    photo.removeFromSuperview()
                }
            } else {
                self.web.transform = .identity
                photo.removeFromSuperview()
            }
        }
        running = animator
        animator.startAnimation()
    }

    /// For a screen we have no photo of, such as after switching between light and dark.
    private func blank() -> UIView {
        let v = UIView()
        v.backgroundColor = Brand.background
        return v
    }

    // MARK: Around the page

    private func configure(for move: PageMove) {
        heroFill.isHidden = !move.hero
        refresher.tintColor = move.hero ? .white : nil
        refresher.layer.zPosition = 1
        if refresher.isRefreshing { refresher.endRefreshing() }
        web.scrollView.refreshControl = move.canRefresh ? refresher : nil
        tabBar.selected = move.tab
        updateTabBar(animated: move.kind == .none || move.kind == .tab)
    }

    private func updateTabBar(animated: Bool = true) {
        let show = activeTab != nil && coverCount == 0 && !keyboardUp
        guard show == (tabBar.alpha == 0 || tabBar.isHidden) else { return }
        guard animated else {
            tabBar.layer.removeAllAnimations()
            tabBar.isHidden = !show
            tabBar.alpha = show ? 1 : 0
            tabBar.transform = .identity
            return
        }
        let slide = !UIAccessibility.isReduceMotionEnabled
        if show {
            tabBar.isHidden = false
            if slide { tabBar.transform = CGAffineTransform(translationX: 0, y: 24) }
        }
        UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
            self.tabBar.alpha = show ? 1 : 0
            self.tabBar.transform = show || !slide ? .identity : CGAffineTransform(translationX: 0, y: 24)
        } completion: { done in
            if done, !show, self.tabBar.alpha == 0 { self.tabBar.isHidden = true }
        }
    }

    private func scrollToTop() {
        web.scrollView.setContentOffset(.zero, animated: !UIAccessibility.isReduceMotionEnabled)
    }

    func pageWillLoad() { covered(0) }

    private func covered(_ count: Int) {
        coverCount = count
        web.scrollView.refreshControl?.isEnabled = count == 0
        web.scrollView.bounces = count == 0
        updateTabBar()
    }

    func page(_ message: String, _ body: [String: Any]) {
        switch message {
        case "haptic": Haptics.play(body["kind"] as? String ?? "light")
        case "refreshed": refresher.endRefreshing()
        case "cover":
            // A sheet inside the page is open: it covers the tab bar and stops the back swipe.
            covered(max(0, body["count"] as? Int ?? 0))
        case "hello":
            channel.pagesReady()
            // The size may have changed while the page was loading, or since the app started.
            web.evaluateJavaScript(TextSize.script)
        case "position": position = body["to"] as? Int ?? position; depth = body["depth"] as? Int ?? depth
        case "theme":
            let style: UIUserInterfaceStyle = switch body["mode"] as? String { case "light": .light; case "dark": .dark; default: .unspecified }
            if view.window?.overrideUserInterfaceStyle != style { view.window?.overrideUserInterfaceStyle = style }
        default: break
        }
    }
}

/// Follows the text size chosen in Settings: the pages multiply their font sizes by these (see scaleText in scripts/build-ios-web.mjs).
/// Titles are already big, so they grow less, as iOS's own do. Beyond this the layouts would stop being usable.
enum TextSize {
    static var scale: CGFloat { min(max(UIFontMetrics(forTextStyle: .body).scaledValue(for: 17) / 17, 0.88), 1.6) }
    static var script: String {
        let title = scale > 1 ? 1 + (scale - 1) * 0.4 : scale
        return "document.documentElement.style.setProperty('--ts','\(scale)');document.documentElement.style.setProperty('--tt','\(title)');document.documentElement.toggleAttribute('data-large-text',\(scale > 1.2));"
    }
}
