import UIKit

/**
 The tab bar: Home and Progress, the log button in the middle, Coach and Profile.

 A system UITabBar can't hold a raised button in its center, so this is built
 from the same parts: system materials, SF Symbols, the tab bar accessibility
 trait, and the large-text preview when a tab is held.
 */
final class TabBarView: UIView, UILargeContentViewerInteractionDelegate {
    struct Tab { let path: String, title: String, icon: String }
    static let tabs = [
        Tab(path: "/", title: "Home", icon: "house"),
        Tab(path: "/progress", title: "Progress", icon: "chart.bar"),
        Tab(path: "/coach", title: "Coach", icon: "sparkles"),
        Tab(path: "/profile", title: "Profile", icon: "person"),
    ]

    var onSelect: ((String) -> Void)?
    var onLog: (() -> Void)?
    var selected: String? { didSet { if selected != oldValue { refresh() } } }

    private var buttons: [UIButton] = []
    private let logButton = LogButton()
    private let bar: UIVisualEffectView
    private let floating: Bool

    override init(frame: CGRect) {
        if #available(iOS 26, *) {
            let glass = UIGlassEffect()
            glass.isInteractive = false
            // Labels must stay readable over a bright photo in dark mode, and a dark one in light mode.
            glass.tintColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.06, green: 0.08, blue: 0.14, alpha: 0.72) : UIColor(white: 1, alpha: 0.45) }
            bar = UIVisualEffectView(effect: glass)
            floating = true
        } else {
            bar = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
            floating = false
        }
        super.init(frame: frame)
        accessibilityTraits = .tabBar
        shouldGroupAccessibilityChildren = true
        addSubview(bar)
        if #available(iOS 26, *) { bar.cornerConfiguration = .capsule() } else {
            let line = UIView()
            line.backgroundColor = .separator
            line.translatesAutoresizingMaskIntoConstraints = false
            bar.contentView.addSubview(line)
            NSLayoutConstraint.activate([
                line.topAnchor.constraint(equalTo: bar.topAnchor), line.leadingAnchor.constraint(equalTo: bar.leadingAnchor),
                line.trailingAnchor.constraint(equalTo: bar.trailingAnchor), line.heightAnchor.constraint(equalToConstant: 1 / traitCollection.displayScale),
            ])
        }

        let row = UIStackView()
        row.distribution = .fillEqually
        row.translatesAutoresizingMaskIntoConstraints = false
        bar.contentView.addSubview(row)
        NSLayoutConstraint.activate([
            row.topAnchor.constraint(equalTo: bar.contentView.topAnchor),
            row.leadingAnchor.constraint(equalTo: bar.contentView.leadingAnchor, constant: 8),
            row.trailingAnchor.constraint(equalTo: bar.contentView.trailingAnchor, constant: -8),
            row.heightAnchor.constraint(equalToConstant: Self.barHeight),
        ])
        for (i, tab) in Self.tabs.enumerated() {
            if i == 2 { row.addArrangedSubview(UIView()) }
            let b = makeButton(tab)
            buttons.append(b)
            row.addArrangedSubview(b)
        }

        logButton.addAction(UIAction { [weak self] _ in
            Haptics.play("light")
            self?.onLog?()
        }, for: .touchUpInside)
        addSubview(logButton)
        accessibilityElements = [buttons[0], buttons[1], logButton, buttons[2], buttons[3]]
        addInteraction(UILargeContentViewerInteraction(delegate: self))
        refresh()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    static let barHeight: CGFloat = 58
    private static let logSize: CGFloat = 60

    /// Height above the bottom edge of the screen, including the home indicator.
    func height(safeBottom: CGFloat) -> CGFloat { Self.barHeight + (floating ? max(safeBottom - 10, 12) : safeBottom) + 16 }

    override func layoutSubviews() {
        super.layoutSubviews()
        let side: CGFloat = floating ? 20 : 0
        bar.frame = CGRect(x: side, y: 16, width: bounds.width - side * 2, height: floating ? Self.barHeight : bounds.height - 16)
        logButton.bounds = CGRect(x: 0, y: 0, width: Self.logSize, height: Self.logSize)
        logButton.center = CGPoint(x: bounds.midX, y: 16 + Self.barHeight / 2 - 10)
    }

    /// The space beside the raised button belongs to the page behind it.
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        bar.frame.contains(point) || logButton.frame.insetBy(dx: -4, dy: -4).contains(point)
    }

    private func makeButton(_ tab: Tab) -> UIButton {
        var c = UIButton.Configuration.plain()
        c.imagePlacement = .top
        c.imagePadding = 3
        c.contentInsets = .init(top: 6, leading: 0, bottom: 6, trailing: 0)
        c.preferredSymbolConfigurationForImage = .init(pointSize: 19, weight: .medium)
        let b = UIButton(configuration: c)
        b.accessibilityLabel = tab.title
        b.accessibilityIdentifier = "tab-\(tab.title)"
        b.showsLargeContentViewer = true
        b.largeContentTitle = tab.title
        b.largeContentImage = UIImage(systemName: "\(tab.icon).fill") ?? UIImage(systemName: tab.icon)
        b.scalesLargeContentImage = true
        b.addAction(UIAction { [weak self] _ in self?.onSelect?(tab.path) }, for: .touchUpInside)
        b.configurationUpdateHandler = { [weak self] b in
            guard let self, var c = b.configuration else { return }
            let on = self.selected == tab.path
            c.image = (on ? UIImage(systemName: "\(tab.icon).fill") : nil) ?? UIImage(systemName: tab.icon)
            c.attributedTitle = AttributedString(tab.title, attributes: .init([.font: UIFont.systemFont(ofSize: 11, weight: on ? .semibold : .medium)]))
            c.baseForegroundColor = on ? Brand.primary : Brand.subtle
            c.background.backgroundColor = .clear
            b.configuration = c
            b.alpha = b.isHighlighted ? 0.55 : 1
        }
        return b
    }

    private func refresh() {
        for (tab, b) in zip(Self.tabs, buttons) {
            let on = selected == tab.path
            b.accessibilityTraits = on ? [.button, .selected] : .button
            b.setNeedsUpdateConfiguration()
        }
    }
}

/// The round brand button in the middle.
private final class LogButton: UIButton {
    private let gradient = CAGradientLayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        gradient.colors = Brand.gradient.map(\.cgColor)
        gradient.locations = [0, 0.45, 1]
        gradient.startPoint = CGPoint(x: 0, y: 0)
        gradient.endPoint = CGPoint(x: 1, y: 1)
        layer.insertSublayer(gradient, at: 0)
        let plus = UIImageView(image: UIImage(systemName: "plus", withConfiguration: UIImage.SymbolConfiguration(pointSize: 26, weight: .semibold)))
        plus.tintColor = .white
        plus.translatesAutoresizingMaskIntoConstraints = false
        addSubview(plus)
        NSLayoutConstraint.activate([plus.centerXAnchor.constraint(equalTo: centerXAnchor), plus.centerYAnchor.constraint(equalTo: centerYAnchor)])
        layer.shadowColor = UIColor(hex: 0x0066F5).cgColor
        layer.shadowOpacity = 0.35
        layer.shadowRadius = 10
        layer.shadowOffset = CGSize(width: 0, height: 5)
        accessibilityLabel = "Log food"
        accessibilityIdentifier = "tab-Log"
        showsLargeContentViewer = true
        largeContentTitle = "Log food"
        largeContentImage = UIImage(systemName: "plus")
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        gradient.frame = bounds
        gradient.cornerRadius = bounds.width / 2
        layer.shadowPath = UIBezierPath(ovalIn: bounds).cgPath
    }

    override var isHighlighted: Bool {
        didSet {
            UIView.animate(withDuration: 0.25, delay: 0, usingSpringWithDamping: 0.7, initialSpringVelocity: 0, options: [.allowUserInteraction, .beginFromCurrentState]) {
                self.transform = self.isHighlighted ? CGAffineTransform(scaleX: 0.92, y: 0.92) : .identity
            }
        }
    }
}
