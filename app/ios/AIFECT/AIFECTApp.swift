import SwiftUI
import PhotosUI
import CoreText
import UIKit
import KakaoSDKCommon
import KakaoSDKAuth

enum WorkListeningAssets {
    static let labels = ["cover": "기본", "turntable-v1": "턴테이블", "projector-v1": "영사기", "scene-v1": "장면전환"]
    static let choices = ["cover", "turntable-v1", "projector-v1", "scene-v1"]
    static let scenes = ["cover": "ListeningCover", "turntable-v1": "ListeningTurntable", "projector-v1": "ListeningProjector", "scene-v1": "ListeningScene"]
    private static let images = Dictionary(uniqueKeysWithValues: scenes.values.flatMap { [$0, $0 + "Thumb"] }.compactMap { name -> (String, UIImage)? in
        guard let data = NSDataAsset(name: name)?.data, let image = UIImage(data: data) else { return nil }
        return (name, image)
    })
    static func image(_ name: String) -> UIImage? { images[name] }
    private static let captionFontName: String? = {
        guard let data = NSDataAsset(name: "ListeningPretendard")?.data,
              let provider = CGDataProvider(data: data as CFData), let font = CGFont(provider) else { return nil }
        CTFontManagerRegisterGraphicsFont(font, nil)
        return font.postScriptName as String?
    }()
    static func captionFont(size: CGFloat) -> Font {
        captionFontName.map { .custom($0, size: size, relativeTo: .callout) } ?? .system(size: size, weight: .regular)
    }
    static func validJPEG(_ data: Data) throws -> Data {
        let prefix = [UInt8](data.prefix(12))
        let jpg = prefix.starts(with: [255, 216, 255]), png = prefix.starts(with: [137, 80, 78, 71])
        let webp = prefix.count == 12 && prefix.starts(with: [82, 73, 70, 70]) && Array(prefix.suffix(4)) == [87, 69, 66, 80]
        guard data.count <= 5 * 1024 * 1024, jpg || png || webp, let image = UIImage(data: data),
              image.size.width > 0, image.size.height > 0, image.size.width * image.size.height * image.scale * image.scale <= 64_000_000 else {
            throw APIError(status: 0, message: "5MB 이하 JPG·PNG·WebP 이미지를 선택해 주세요.")
        }
        let scale = min(1, 1600 / max(image.size.width, image.size.height))
        let size = CGSize(width: floor(image.size.width * scale), height: floor(image.size.height * scale))
        let config = UIGraphicsImageRendererFormat()
        config.scale = 1; config.opaque = true
        let resized = UIGraphicsImageRenderer(size: size, format: config).image { _ in
            UIColor.black.setFill(); UIRectFill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let jpeg = resized.jpegData(compressionQuality: 0.88), jpeg.count <= 5 * 1024 * 1024 else {
            throw APIError(status: 0, message: "커버사진을 저장할 수 없습니다.")
        }
        return jpeg
    }
}

struct WorkListeningStage: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    let template: String?
    var photo: UIImage? = nil
    var path: String? = nil
    var position: Double = 0
    var duration: Double = 0
    var playing = false
    var caption = ""
    var play: (() -> Void)? = nil
    var seek: ((Double) -> Void)? = nil
    var scenePhotos: [WorkScenePhoto] = []
    var previewSceneID: Binding<String?>? = nil
    var readScenePosition: (() -> Double)? = nil
    @State private var loadedPhoto: UIImage?
    @State private var photoError = false
    @State private var scrub: Double?

    private var mode: String {
        let selected = template ?? "cover"
        if selected == "scene-v1" { return selected }
        return photoError && photo == nil || WorkListeningAssets.labels[selected] == nil ? "cover" : selected
    }
    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size.width
            ZStack(alignment: .bottom) {
                artwork(size)
                VStack(spacing: 3) {
                    if !caption.isEmpty {
                        Text(caption).font(WorkListeningAssets.captionFont(size: 15))
                            .foregroundStyle(.white).lineLimit(2).multilineTextAlignment(.center)
                            .shadow(color: .black, radius: 3, y: 1)
                            .padding(.horizontal, 10).padding(.bottom, 1)
                    }
                    HStack(spacing: 7) {
                        Button { previewSceneID?.wrappedValue = nil; play?() } label: {
                            Image(systemName: playing ? "pause.fill" : "play.fill").font(.system(size: 18))
                                .frame(width: 34, height: 34).background(.white.opacity(0.10), in: Circle())
                                .overlay(Circle().strokeBorder(.white.opacity(0.32)))
                                .frame(width: 44, height: 44).contentShape(Rectangle())
                        }.buttonStyle(.plain).disabled(play == nil)
                            .accessibilityLabel(playing ? "일시정지" : "재생")
                        Text(timeLabel(scrub ?? position))
                        Slider(value: Binding(get: { min(duration, scrub ?? position) }, set: { previewSceneID?.wrappedValue = nil; scrub = $0 }),
                               in: 0...max(duration, 1), onEditingChanged: { editing in
                            if !editing, let target = scrub { seek?(target); scrub = nil }
                        }).disabled(seek == nil || duration <= 0).accessibilityLabel("재생 위치").tint(Brand.aqua)
                        Text(timeLabel(duration))
                    }.font(.caption2.monospacedDigit()).foregroundStyle(.white)
                }.padding(.horizontal, 8).padding(.bottom, 1)
                    .background(LinearGradient(colors: [.clear, .black.opacity(0.67)], startPoint: .top, endPoint: .bottom))
            }.frame(width: size, height: size)
                .background(Brand.card).clipShape(RoundedRectangle(cornerRadius: 14))
        }.aspectRatio(1, contentMode: .fit)
            .accessibilityIdentifier("work-listening-scene")
            .task(id: path) {
                loadedPhoto = nil; photoError = false
                guard let path else { return }
                do {
                    let data = try await API.shared.request(path)
                    try Task.checkCancellation()
                    loadedPhoto = UIImage(data: data); photoError = loadedPhoto == nil
                } catch is CancellationError { }
                catch { photoError = true }
            }
    }
    @ViewBuilder private func artwork(_ size: CGFloat) -> some View {
        let cover = photo ?? loadedPhoto ?? WorkListeningAssets.image("ListeningCover")
        let moving = playing && !reduceMotion && scenePhase == .active
        if mode == "scene-v1" {
            WorkSceneArtwork(photos: scenePhotos, previewID: previewSceneID?.wrappedValue,
                             position: scrub ?? position, playing: scrub == nil && playing,
                             readPosition: scrub == nil ? readScenePosition : nil, cover: cover)
        } else if mode == "cover" || WorkListeningAssets.image(WorkListeningAssets.scenes[mode] ?? "") == nil {
            picture(cover, width: size, height: size)
        } else if mode == "turntable-v1" {
            ZStack(alignment: .topLeading) {
                picture(WorkListeningAssets.image("ListeningTurntable"), width: size, height: size)
                picture(cover, width: size * 0.28, height: size * 0.28)
                    .rotationEffect(.degrees(reduceMotion ? 0 : position * 30))
                    .frame(width: size * 0.259, height: size * 0.266)
                    .clipShape(Ellipse()).position(x: size * 0.4285, y: size * 0.508)
                if moving {
                    Canvas { context, dimensions in
                        for index in 0..<8 {
                            let t = (position / (4 + Double(index) * 0.31) + Double(index) * 0.16).truncatingRemainder(dividingBy: 1)
                            let x = dimensions.width * (0.06 + CGFloat(index) * 0.121)
                            let y = dimensions.height * CGFloat(t)
                            var streak = Path(); streak.move(to: CGPoint(x: x, y: y))
                            streak.addLine(to: CGPoint(x: x - 0.4, y: y + dimensions.height * 0.14))
                            context.stroke(streak, with: .color(.white.opacity(0.48)), style: StrokeStyle(lineWidth: 0.8, lineCap: .round))
                        }
                    }.frame(width: size, height: size * 0.21).clipped().allowsHitTesting(false)
                }
            }.frame(width: size, height: size)
        } else {
            ZStack(alignment: .topLeading) {
                picture(WorkListeningAssets.image("ListeningProjector"), width: size, height: size)
                if moving {
                    reel(size, x: 0.1625, y: 0.261, width: 0.103, height: 0.23)
                    reel(size, x: 0.205, y: 0.667, width: 0.056, height: 0.16)
                }
                picture(cover, width: size * 0.584, height: size * 0.546)
                    .offset(x: moving ? size * CGFloat(sin(position * 4)) * 0.0005 : 0)
                    .frame(width: size * 0.584, height: size * 0.546).clipped()
                    .brightness(moving ? -0.035 + sin(position * 13) * 0.075 : 0)
                    .position(x: size * 0.675, y: size * 0.428)
                if moving {
                    Canvas { context, dimensions in
                        var beam = Path()
                        beam.move(to: CGPoint(x: size * 0.21, y: size * 0.50))
                            beam.addLine(to: CGPoint(x: size * 0.383, y: size * CGFloat(0.19 + 0.012 * sin(position * 4))))
                        beam.addLine(to: CGPoint(x: size * 0.383, y: size * 0.67))
                        beam.closeSubpath()
                        context.fill(beam, with: .color(.orange.opacity(0.13 + 0.06 * sin(position * 5))))
                        if position.truncatingRemainder(dividingBy: 2.8) < 0.16 {
                            var scratch = Path()
                            scratch.move(to: CGPoint(x: size * 0.79, y: size * 0.17))
                            scratch.addLine(to: CGPoint(x: size * 0.785, y: size * 0.68))
                            context.stroke(scratch, with: .color(.white.opacity(0.4)), lineWidth: 0.7)
                        }
                    }.frame(width: size, height: size).allowsHitTesting(false)
                }
            }.frame(width: size, height: size).offset(y: -size * 0.02)
        }
    }
    private func reel(_ size: CGFloat, x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat) -> some View {
        let side = size * height
        return picture(WorkListeningAssets.image("ListeningProjector"), width: size, height: size)
            .offset(x: size * (0.5 - x), y: size * (0.5 - y))
            .frame(width: size * width, height: side).clipped()
            .scaleEffect(x: height / width, y: 1)
            .rotationEffect(.degrees(position * 360 / 7))
            .scaleEffect(x: width / height, y: 1)
            .frame(width: size * width, height: side).clipShape(Ellipse())
            .position(x: size * x, y: size * y).accessibilityHidden(true)
    }
    @ViewBuilder private func picture(_ image: UIImage?, width: CGFloat, height: CGFloat) -> some View {
        if let image { Image(uiImage: image).resizable().scaledToFill().frame(width: width, height: height).clipped().accessibilityHidden(true) }
        else { Brand.card.frame(width: width, height: height) }
    }
    private func timeLabel(_ value: Double) -> String {
        let seconds = Int(max(0, value.isFinite ? value : 0))
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }
}

struct WorkListeningChoices: View {
    @Binding var selected: String
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 9) {
                ForEach(WorkListeningAssets.choices, id: \.self) { key in
                    let active = key == (WorkListeningAssets.labels[selected] == nil ? "cover" : selected)
                    Button { selected = key } label: {
                        VStack(spacing: 4) {
                            if let name = WorkListeningAssets.scenes[key], let thumbnail = WorkListeningAssets.image(name + "Thumb") {
                                Image(uiImage: thumbnail).resizable().scaledToFill().frame(width: 66, height: 66)
                                    .clipShape(RoundedRectangle(cornerRadius: 5)).accessibilityHidden(true)
                            }
                            Text(WorkListeningAssets.labels[key] ?? "").font(.caption2)
                        }.padding(5).frame(width: 76).background(Brand.card, in: RoundedRectangle(cornerRadius: 8))
                            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(active ? Brand.aqua : AifectDesign.stroke, lineWidth: 1))
                            .overlay(alignment: .topTrailing) {
                                if active {
                                    Image(systemName: "checkmark").font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(Brand.background).frame(width: 16, height: 16)
                                        .background(Brand.aqua, in: Circle()).padding(6).accessibilityHidden(true)
                                }
                            }
                    }.buttonStyle(.plain).accessibilityLabel(WorkListeningAssets.labels[key] ?? "")
                        .accessibilityIdentifier("listening-template-"+key).accessibilityAddTraits(active ? [.isSelected] : [])
                }
            }
        }
    }
}

struct WorkAppearanceFields: View {
    var photo: UIImage?
    var path: String?
    @Binding var selection: PhotosPickerItem?
    @Binding var template: String
    var scenePhotos: Binding<[WorkScenePhoto]>? = nil
    var previewSceneID: Binding<String?>? = nil
    var sceneBusyChanged: (Bool) -> Void = { _ in }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("작품 커버사진").font(.subheadline.weight(.semibold))
            HStack(spacing: 12) {
                Group {
                    if let photo { Image(uiImage: photo).resizable().scaledToFill() }
                    else {
                        RemoteArtwork(url: path.flatMap { try? Endpoint.url($0) }, maxPixelSize: 128) {
                            $0.resizable().scaledToFill()
                        } placeholder: {
                            if let image = WorkListeningAssets.image("ListeningCover") { Image(uiImage: image).resizable().scaledToFill() }
                        }
                    }
                }.frame(width: 48, height: 48).clipShape(RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 4) {
                    PhotosPicker("커버사진 변경", selection: $selection, matching: .images, preferredItemEncoding: .compatible)
                        .buttonStyle(CatalogButtonStyle())
                    Text("JPG · PNG · WebP · 최대 5MB").font(.caption).foregroundStyle(.secondary)
                }
            }
            Text("감상 화면 템플릿").font(.subheadline.weight(.semibold)).padding(.top, 5)
            WorkListeningChoices(selected: $template)
            if template == "scene-v1", let scenePhotos, let previewSceneID {
                WorkScenePhotoEditor(photos: scenePhotos, previewID: previewSceneID, busyChanged: sceneBusyChanged)
            }
        }
    }
}

struct WorkMessageShareView: View {
    @Environment(\.dismiss) private var dismiss
    let id: String
    let title: String
    let kind: String
    @State private var query = ""
    @State private var recipients: [[String: Any]] = []
    @State private var selected: String?
    @State private var requests: [String: String] = [:]
    @State private var sending = false
    @State private var error: String?
    var body: some View {
        NavigationStack {
            List {
                Section(title) { TextField("받는 사람 검색", text: $query).disabled(sending) }
                if recipients.isEmpty { Text("닉네임이나 ID로 받는 사람을 검색해 주세요.").foregroundStyle(.secondary) }
                ForEach(recipients, id: \.selfID) { person in
                    Button { selected = person.selfID } label: {
                        HStack {
                            Text(person.string("nickname"))
                            Spacer()
                            if selected == person.selfID { Image(systemName: "checkmark").accessibilityLabel("선택됨") }
                        }
                    }.disabled(sending)
                }
                if let error { Text(error).foregroundStyle(.red) }
                Button(sending ? "보내는 중…" : "메시지 보내기") { Task { await send() } }.disabled(selected == nil || sending)
            }
            .navigationTitle("작품 공유").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("닫기") { dismiss() }.disabled(sending) } }
            .interactiveDismissDisabled(sending)
            .task(id: query) {
                let value = query
                selected = nil
                do {
                    try await Task.sleep(for: .milliseconds(180))
                    let data = try await API.shared.call("/api/dm/recipients/search?suggested=1&q=" + Endpoint.query(String(query.prefix(100))))
                    try Task.checkCancellation()
                    if value == query { recipients = data.objects("members"); error = nil }
                } catch is CancellationError { }
                catch { if value == query { self.error = error.localizedDescription } }
            }
        }
    }
    private func send() async {
        guard !sending, let selected else { return }
        sending = true; error = nil
        defer { sending = false }
        let request = requests[selected] ?? UUID().uuidString
        requests[selected] = request
        var body: [String: Any] = ["track_id": id, "request_id": request]
        if kind == "dubbing" { body["track_kind"] = "dubbing" }
        do {
            _ = try await API.shared.call("/api/dm/" + Endpoint.pathID(selected), method: "POST", body: body)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}


@main
struct AIFECTApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var model = AppModel()
    @State private var assetReview: SiteWorkspace?
    init() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-onboarding-ui-test"), ProcessInfo.processInfo.arguments.contains("-onboarding-reset") {
            UserDefaults(suiteName: "kr.co.aifect.onboarding-uitest")?.removePersistentDomain(forName: "kr.co.aifect.onboarding-uitest")
        }
        #endif
        if let key = Bundle.main.object(forInfoDictionaryKey: "KakaoNativeAppKey") as? String {
            KakaoSDK.initSDK(appKey: key)
        }
    }
    private func handleURL(_ url: URL) {
        if let review = SiteWorkspace(productReview: url) {
            assetReview = review
            return
        }
        if AuthApi.isKakaoTalkLoginUrl(url) {
            _ = AuthController.handleOpenUrl(url: url)
            return
        }
        #if DEBUG
        model.macBrowserCallback(url)
        #endif
    }
    private var normalWindow: some View {
        OnboardingGate { RootView().environmentObject(model).preferredColorScheme(.dark).tint(Brand.aqua) }
            .onOpenURL(perform: handleURL)
            .sheet(item: $assetReview) { review in
                NavigationStack {
                    AssetReviewPage(space: review).id(review.id)
                        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("닫기") { assetReview = nil } } }
                }.environmentObject(model).preferredColorScheme(.dark)
            }
    }
    var body: some Scene {
        WindowGroup {
            #if DEBUG
            if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil {
                Color.clear
            } else if ProcessInfo.processInfo.arguments.contains("-onboarding-ui-test") {
                OnboardingGate(defaults: onboardingTestDefaults) { FeedbackUITestView() }
                    .environment(\.dynamicTypeSize, ProcessInfo.processInfo.arguments.contains("-onboarding-large") ? .accessibility1 : .large)
            } else if FeedbackUIFixture.enabled {
                FeedbackUITestView()
            } else if ProcessInfo.processInfo.arguments.contains("-ad-integration-test") {
                AdIntegrationTestView()
            } else {
                normalWindow
            }
            #else
            normalWindow
            #endif
        }
    }
    #if DEBUG
    private var onboardingTestDefaults: UserDefaults {
        let name = "kr.co.aifect.onboarding-uitest"
        let defaults = UserDefaults(suiteName: name)!
        return defaults
    }
    #endif
}

/// Android parity values from NativeScreens.kt. This is an importable UI foundation,
/// not a replacement for the iOS project's navigation, audio or account services.
enum AifectDesign {
    static let background = Color(aifectHex: 0x0B1024)
    static let surface = Color(aifectHex: 0x1B2136)
    static let raised = Color(aifectHex: 0x1F1F26)
    static let stroke = Color(aifectHex: 0xB7B6FF).opacity(0.32)
    static let text = Color(aifectHex: 0xF3F6F8)
    static let secondaryText = Color(aifectHex: 0xCDD2DC)
    static let muted = Color(aifectHex: 0xA9B0C1)
    static let pink = Color(aifectHex: 0xD6BAFF)
    static let mint = Color(aifectHex: 0xAEEBDF)
    static let violet = Color(aifectHex: 0xB7B6FF)
    static let iconBackground = Color(aifectHex: 0x0F1117)
    static let gutter: CGFloat = 20
    static let cardRadius: CGFloat = 22
    static let artworkRadius: CGFloat = 16
    static let touchTarget: CGFloat = 48
    static let mainTabs = ["홈", "커뮤니티", "플레이", "메시지", "마이"]
    static let communityTabs = ["추천", "커버", "듀엣", "크루", "팔로잉"]
}

extension Color {
    init(aifectHex value: UInt32) {
        self.init(.sRGB, red: Double((value >> 16) & 255) / 255,
                  green: Double((value >> 8) & 255) / 255,
                  blue: Double(value & 255) / 255, opacity: 1)
    }
}

/// Import AifectWordmark.imageset first; preserve its original gradient and white letters.
struct AifectWordmark: View {
    var body: some View {
        Image("AifectWordmark")
            .renderingMode(.original)
            .resizable()
            .scaledToFit()
            .frame(width: 120, height: 29).padding(.vertical, 8)
            .accessibilityLabel("AIFECT")
    }
}

struct AifectAppMark: View {
    var size: CGFloat = 108
    var body: some View {
        Image("AifectMark")
            .renderingMode(.original)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityLabel("AIFECT")
    }
}

enum Brand {
    static let background = AifectDesign.background
    static let card = AifectDesign.surface
    static let pink = AifectDesign.pink
    static let aqua = AifectDesign.mint
    static let gradient = LinearGradient(colors: [pink, AifectDesign.violet, aqua], startPoint: .leading, endPoint: .trailing)
}

struct CoverArt: View {
    let song: Song
    var size: CGFloat = 58
    var body: some View { AlbumArtwork(song: song, maxPixelSize: Int(size * 3)).frame(width: size, height: size).accessibilityHidden(true) }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var account = false
    @State private var keyboardVisible = false
    @State private var homePage = "추천"
    @State private var homeChartPage = 0
    @State private var homeSection: String? = "추천"
    @State private var communityTab = "라이브"
    private var integrationEnabled: Bool {
        #if DEBUG
        return !FeedbackUIFixture.enabled
        #else
        return true
        #endif
    }
    @ObservedObject private var push = PushNotifications.shared
    var body: some View {
        VStack(spacing: 0) {
        NavigationStack(path: $model.navigationPath) {
            // Only the active page is mounted. UIKit-backed scroll/paging views
            // must leave the hierarchy to avoid stale hit targets and tab snapshots.
            page(tab: model.selectedTab) {
                switch model.selectedTab {
                case 0: ListenView(page: $homePage, chartPage: $homeChartPage, homeSection: $homeSection)
                case 1: LiveCommunity(tab: $communityTab)
                case 2: MobilePlayView()
                case 3: MessagesView()
                default: MyMusicView()
                }
            }.animation(nil, value: model.selectedTab)
            .toolbar(.hidden, for: .tabBar)
            .navigationTitle("").navigationBarTitleDisplayMode(.inline)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: PushDestination.self) { PushDestinationView(route: $0).id(model.userID ?? "guest").streamingPage() }
            .navigationDestination(for: Song.self) { TrackDetailView(song: $0).streamingPage() }
            .navigationDestination(for: AppRoute.self) { route in
                switch route {
                case .player: PlayerView(player: model.player).streamingPage()
                case .account: AccountView().streamingPage()
                case .menu: AppMenuView().streamingPage()
                case .inventory: PlayerInventoryView().streamingPage()
                }
            }
            .navigationDestination(for: MessageRoute.self) { route in
                if !route.crew && isOfficialNoticePeer(route.id) {
                    OfficialNoticeConversation().id(model.userID ?? "guest").streamingPage()
                } else {
                    ChatPage(path: route.crew ? "/api/crews/\(Endpoint.pathID(route.id))/messages" : "/api/dm/\(Endpoint.pathID(route.id))", title: route.title, crew: route.crew).streamingPage()
                }
            }
            .navigationDestination(isPresented: $account) { AccountView().streamingPage() }
        }.contentShape(Rectangle()).clipped().zIndex(0)
            if !keyboardVisible && !model.chatOpen && model.visibleWorkspaces.isEmpty {
                VStack(spacing: 0) {
                    if !model.playerPageVisible { MiniPlayer(player: model.player) }
                    MainBottomBar(selection: $model.selectedTab)
                }.background(Brand.background).zIndex(1)
            }
        }
        .background(OutsideInputDismissal().allowsHitTesting(false))
        .onReceive(NotificationCenter.default.publisher(for: UIScene.didEnterBackgroundNotification)) { _ in
            UIApplication.shared.ignoreSnapshotOnNextApplicationLaunch()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardVisible = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardVisible = false }
        .sheet(isPresented: $model.showLogin) { LoginView() }
        .onChange(of: push.destination) { _, route in
            guard let route, route.recipient == model.userID else { return }
            model.navigationPath.append(route); push.destination = nil
        }
        .alert("AIFECT", isPresented: Binding(get: { model.notice != nil }, set: { if !$0 { model.notice = nil } })) {
            Button("확인", role: .cancel) { model.notice = nil }
        } message: { Text(model.notice ?? "") }
        .task(id: "\(model.userID ?? "guest"):\(scenePhase == .active)") {
            guard scenePhase == .active, model.userID != nil else { return }
            while !Task.isCancelled { await model.refreshInbox(); do { try await Task.sleep(for: .seconds(5)) } catch { break } }
        }
        .task { await model.refresh(); if integrationEnabled { _ = StorePayments.shared; await ListeningAds.shared.consent() } }
        .task(id: model.userID) {
            guard integrationEnabled else { return }
            StorePayments.shared.resetAccount()
            await push.bind(model.userID)
            guard model.userID != nil else { return }
            await StorePayments.shared.retryUnfinished()
            try? await model.loadMe()
        }
    }
    private func page<Content: View>(tab: Int, @ViewBuilder content: () -> Content) -> some View {
        VStack(spacing: 0) {
            if tab == 0 || tab == 4 { StreamingRootHeader(account: $account, isHome: tab == 0) }
            content().id(model.userID ?? "guest")
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top).clipped().contentShape(Rectangle())
            .scrollContentBackground(.hidden).background { CatalogBackdrop() }.background(Brand.background)
            // Each tab supplies its own preference; applying this only to the
            // TabView can leave the system tab bar's touch surface over our bar.
            .toolbar(.hidden, for: .tabBar)
    }
}

struct SongRow: View {
    @EnvironmentObject var model: AppModel
    let song: Song
    let queue: [Song]
    var onDetail: ((Song) -> Void)? = nil
    @State private var detail = false
    var body: some View {
        HStack(spacing: 13) {
            Button { model.player.play(song, queue: queue) } label: { CoverArt(song: song) }.buttonStyle(.plain).accessibilityLabel("\(song.title), \(song.credit), 재생")
            Button { if let onDetail { onDetail(song) } else { detail = true } } label: {
                VStack(alignment: .leading, spacing: 5) {
                    CoverPickTitle(song: song).font(.system(size: 15, weight: .semibold)).foregroundStyle(AifectDesign.text).lineLimit(1)
                    Text(song.credit).font(.system(size: 13)).lineLimit(1)
                    Text(song.isCover ? "\(song.coverMode == "duet" ? "듀엣" : "솔로 커버") · \(song.plays ?? 0)회 재생" : "\(song.genreLabel) · \(timeLabel(song.duration))").font(.system(size: 12)).lineLimit(1)
                    TrackReactionCounts(song: song).font(.system(size: 10))
                }.foregroundStyle(AifectDesign.muted).frame(maxWidth: .infinity, alignment: .leading)
            }.buttonStyle(.plain).accessibilityLabel("\(song.title) 상세")
            Button { model.player.play(song, queue: queue) } label: { Image(systemName: "play.fill").frame(width: 32, height: 44) }.foregroundStyle(AifectDesign.secondaryText).accessibilityLabel("\(song.title) 재생")
            SaveMusicButton(song: song, compact: true)
        }.padding(.vertical, 9).navigationDestination(isPresented: $detail) { TrackDetailView(song: song) }
    }
}

struct RetryCard: View {
    let message: String
    let action: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 10) { Text(message).font(.subheadline); Button("다시 시도", action: action).buttonStyle(.bordered) }
            .frame(maxWidth: .infinity, alignment: .leading).padding().background(Brand.card, in: RoundedRectangle(cornerRadius: 16))
    }
}

struct SearchView: View {
    var discovery = false
    var onPopularChart: (() -> Void)? = nil
    @EnvironmentObject var model: AppModel
    @State private var query = ""
    @State private var results: [Song] = []
    @State private var people: [[String: Any]] = []
    @State private var artists: [[String: Any]] = []
    @State private var lists: [[String: Any]] = []
    @State private var loading = false
    @State private var error: String?
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                if discovery { Text("발견").font(.title2.bold()) }
                if discovery { Text("지금의 기분에서, 다음 취향까지").font(.system(size: 13)).foregroundStyle(AifectDesign.muted) }
                CatalogSearchField(prompt: "곡 · 아티스트 검색", text: $query).accessibilityIdentifier("music-search")
                Text("제작자와 플레이리스트도 함께 찾아요").font(.system(size: 11)).foregroundStyle(AifectDesign.muted)
                if query.isEmpty && discovery {
                    Text("바로 발견하기").font(.headline)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack {
                            if let onPopularChart {
                                Button(action: onPopularChart) { Label("인기 차트", systemImage: "chart.line.uptrend.xyaxis") }.accessibilityIdentifier("discovery-chart")
                            } else {
                                NavigationLink { PopularChartView() } label: { Label("인기 차트", systemImage: "chart.line.uptrend.xyaxis") }
                            }
                            Button { model.selectTab(2) } label: { Label("플레이", systemImage: "play.fill") }
                            NavigationLink { MusicCollectionView(title: "커버곡 둘러보기", path: "/api/community?kind=cover") } label: { Label("커버곡", systemImage: "person.2.fill") }
                        }.buttonStyle(CatalogButtonStyle())
                    }
                    Text("기분과 순간").font(.headline)
                    MoodMusicShelf()
                    Text("장르별로 둘러보기").font(.headline)
                    GenreMusicGrid()
                    NavigationLink("공개 플레이리스트") { ExploreView().streamingPage() }
                } else if query.isEmpty {
                    Text("어떤 음악을 찾고 있나요?").font(.title2.bold()).padding(.top)
                    Text("곡 제목이나 아티스트 이름으로 검색해보세요.").foregroundStyle(.secondary)
                    NavigationLink { ExploreView().streamingPage() } label: { Label("장르 · 크루 · 플레이리스트 둘러보기", systemImage: "sparkles").font(.system(size: 13)) }.frame(minHeight: 44)
                    Text("추천 음악").font(.headline).padding(.top, 24)
                    ForEach(model.chart.prefix(10)) { SongRow(song: $0, queue: model.chart) }
                } else if loading { ProgressView().frame(maxWidth: .infinity).padding(40) }
                else if let error { Text(error).foregroundStyle(.secondary) }
                else if results.isEmpty && people.isEmpty && artists.isEmpty && lists.isEmpty { ContentUnavailableView("검색 결과가 없어요", systemImage: "magnifyingglass", description: Text("‘\(query)’과 일치하는 음악이 없습니다.")) }
                else {
                    ForEach(results) { SongRow(song: $0, queue: results) }
                    if !people.isEmpty { Text("창작자").font(.headline) }
                    ForEach(people, id: \.selfID) { person in NavigationLink { ProfilePage(id: person.string("id")).streamingPage() } label: { PersonRow(person: person) } }
                    if !artists.isEmpty { Text("아티스트").font(.headline) }
                    ForEach(artists, id: \.selfID) { person in NavigationLink { ProfilePage(id: person.string("id"), kind: "artist").streamingPage() } label: { PersonRow(person: person) } }
                    if !lists.isEmpty { Text("플레이리스트").font(.headline) }
                    ForEach(lists, id: \.selfID) { item in NavigationLink(item.string("name")) { PlaylistView(id: item.string("id"), title: item.string("name")) } }
                }
            }.padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
        .onSubmit(of: .search) { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
        .task(id: query) {
            let value = query.trimmingCharacters(in: .whitespacesAndNewlines)
            results = []; people = []; artists = []; lists = []; error = nil
            guard !value.isEmpty else { loading = false; return }
            loading = true
            do {
                try await Task.sleep(for: .milliseconds(300))
                let response = try await API.shared.call("/api/search?q=\(Endpoint.query(value))")
                try Task.checkCancellation(); results = response.songs(); people = response.objects("producers"); artists = response.objects("artists"); lists = response.objects("playlists"); loading = false
            } catch is CancellationError {} catch { if !Task.isCancelled { self.error = error.localizedDescription; loading = false } }
        }
    }
}

struct CommunityView: View {
    @EnvironmentObject var model: AppModel
    @State private var filter = "추천"
    @State private var kind = "전체"
    @State private var filters = false
    @State private var songs: [Song] = []
    @State private var error: String?
    @State private var loading = false
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                StreamingTabs(items: ["추천", "팔로잉", "크루"], selection: $filter, fullUnderline: true, underline: Brand.pink)
                Button { filters.toggle() } label: { Image(systemName: "slider.horizontal.3").foregroundStyle(AifectDesign.muted).frame(width: 44, height: 44) }.accessibilityLabel("음악 필터")
            }.padding(.horizontal, 14).padding(.top, 4)
            if filters { ParityChips(items: ["전체", "제작곡", "커버", "듀엣"], selection: $kind).padding(.horizontal, 14) }
            if filter == "크루" { CrewsView() }
            else if filter == "팔로잉" && model.user == nil { LoginPrompt(title: "팔로잉의 음악을 만나보세요") }
            else {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        if let error { RetryCard(message: error) { Task { await load() } } }
                        if loading { ProgressView() }
                        else if songs.isEmpty && error == nil { ContentUnavailableView("아직 공개된 음악이 없어요", systemImage: "person.2.wave.2") }
                        ForEach(songs) { CommunityMusicCard(song: $0, queue: songs) }
                    }.padding(.horizontal, 14).padding(.vertical, 8)
                }.refreshable { await load() }
            }
        }.task(id: filter + kind + (model.userID ?? "guest")) { await load() }
    }
    private func load() async {
        guard filter != "크루", filter != "팔로잉" || model.user != nil else { return }
        songs = []; error = nil; loading = true
        let query = kind == "듀엣" ? "kind=cover&cover_mode=duet" : kind == "커버" ? "kind=cover" : kind == "제작곡" ? "kind=original" : "kind="
        do { let value = try await API.shared.call("/api/community?" + query + (filter == "팔로잉" ? "&following=1" : "")); try Task.checkCancellation(); songs = value.songs(); loading = false; await model.loadFollows() }
        catch is CancellationError {} catch { if !Task.isCancelled { self.error = error.localizedDescription; loading = false } }
    }
}
struct SongActions: View {
    let song: Song
    @State private var detail = false
    var body: some View { Button { detail = true } label: { Label("좋아요 · 담기 · 댓글", systemImage: "ellipsis").font(.caption).frame(minHeight: 44) }.navigationDestination(isPresented: $detail) { TrackDetailView(song: song) } }
}

struct MiniPlayer: View {
    @ObservedObject var player: MusicPlayer
    @EnvironmentObject private var model: AppModel
    @State private var dubbingDetail = false
    var body: some View {
        if let song = player.current {
            VStack(spacing: 0) {
                HStack(spacing: 0) {
                    Button { if player.dubbingProject != nil { dubbingDetail = true } else { model.navigationPath.append(AppRoute.player) } } label: {
                        HStack(spacing: 9) { CoverArt(song: song, size: 42); VStack(alignment: .leading, spacing: 3) { CoverPickTitle(song: song).font(.subheadline.bold()).lineLimit(1); Text(player.error ?? song.credit).font(.caption).foregroundStyle(AifectDesign.muted).lineLimit(1) }.frame(maxWidth: .infinity, alignment: .leading) }.frame(minHeight: 44)
                    }.buttonStyle(.plain).accessibilityLabel("재생 화면 열기")
                    if player.loading { ProgressView().frame(width: 44) }
                    else { Button { player.toggle() } label: { Image(systemName: player.playing ? "pause.fill" : "play.fill").font(.title3).frame(width: 44, height: 44) }.accessibilityLabel(player.playing ? "일시정지" : "재생") }
                    if player.dubbingProject == nil { Button { player.next() } label: { Image(systemName: "forward.end.fill").frame(width: 44, height: 44) }.accessibilityLabel("다음 곡") }
                    Button { player.close() } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }.accessibilityLabel("재생 종료")
                }
                if player.dubbingProject == nil {
                    HStack(spacing: 2) {
                        Button { Task { await model.toggleLike(song) } } label: { Image(systemName: model.likes.contains(where: { $0.id == song.id }) ? "heart.fill" : "heart").frame(width: 40, height: 36) }.accessibilityLabel("좋아요")
                        VStack(alignment: .leading, spacing: 0) {
                            if player.miniLyricsOpen {
                                Text(player.lyric.isEmpty ? "음악과 함께하는 순간" : player.lyric)
                                    .lineLimit(player.followingLyric.isEmpty ? 2 : 1).accessibilityIdentifier("mini-player-lyric")
                                if !player.followingLyric.isEmpty { Text(player.followingLyric).lineLimit(1) }
                            }
                        }.font(.system(size: 11)).foregroundStyle(AifectDesign.muted).frame(maxWidth: .infinity, alignment: .leading)
                        Button { player.miniLyricsOpen.toggle() } label: {
                            Text("가사").font(.system(size: 12)).frame(width: 44, height: 36)
                        }.buttonStyle(.plain)
                            .foregroundStyle(player.miniLyricsOpen ? Color(aifectHex: 0x8EDDD2) : AifectDesign.text)
                            .accessibilityAddTraits(player.miniLyricsOpen ? .isSelected : [])
                            .accessibilityIdentifier("mini-player-lyrics-toggle")
                        SaveMusicButton(song: song, compact: true)
                        Button { player.cyclePlaybackMode() } label: { Image(systemName: player.playbackModeIcon).frame(width: 40, height: 36) }.accessibilityLabel("재생 방식").accessibilityValue(player.playbackModeLabel)
                    }
                } else {
                    HStack { Text(timeLabel(player.position)).font(.caption2); Slider(value: Binding(get: { player.position }, set: player.seek), in: 0...max(1, player.duration)).accessibilityLabel("더빙 재생 위치"); Text(timeLabel(player.duration)).font(.caption2) }
                }
            }.foregroundStyle(AifectDesign.text).padding(.horizontal, 7).padding(.vertical, 5)
                .background(LinearGradient(colors: [Color(aifectHex: 0x25243C), StreamStyle.panel], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(StreamStyle.purple.opacity(0.6))).padding(.horizontal, 10).padding(.top, 4)
                .sheet(isPresented: $dubbingDetail) { if let project = player.dubbingProject { CompletedDubbingView(id: project.selfID) } }
        }
    }
}

struct SongPlaybackControls: View {
    let song: Song
    @ObservedObject var player: MusicPlayer
    var inFullPlayer = false
    private var active: Bool { player.current?.id == song.id }
    private var duration: Double { active && player.duration > 0 ? player.duration : song.duration }
    private var position: Double { active ? player.position : 0 }
    private var isPlaying: Bool { active && player.playing }

    var body: some View {
        VStack(spacing: 4) {
            Slider(value: Binding(get: { min(position, max(1, duration)) }, set: { player.seek($0) }), in: 0...max(1, duration))
                .disabled(!active || player.duration <= 0).tint(Brand.aqua).accessibilityLabel("재생 위치")
            HStack { Text(timeLabel(position)); Spacer(); Text(timeLabel(duration)) }
                .font(.caption.monospacedDigit()).foregroundStyle(AifectDesign.muted)
            HStack(spacing: 0) {
                Button { player.shuffled.toggle() } label: { Image(systemName: "shuffle").foregroundStyle(active && player.shuffled ? Brand.aqua : AifectDesign.muted).frame(maxWidth: .infinity, minHeight: 44) }
                    .disabled(!active).accessibilityLabel("셔플")
                Button { player.previous() } label: { Image(systemName: "backward.end.fill").frame(maxWidth: .infinity, minHeight: 44) }
                    .disabled(!active).accessibilityLabel("이전 곡")
                Button {
                    if active && player.error == nil { player.toggle() }
                    else { player.play(song, queue: player.queue.contains(where: { $0.id == song.id }) ? player.queue : [song]) }
                } label: {
                    Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 27, weight: .semibold)).foregroundStyle(Brand.background)
                        .frame(width: 64, height: 64).background(Brand.gradient, in: Circle())
                        .overlay(Circle().stroke(.white.opacity(0.5), lineWidth: 1))
                        .shadow(color: AifectDesign.violet.opacity(0.28), radius: 6)
                }.accessibilityLabel(isPlaying ? "일시정지" : "재생")
                Button { player.next() } label: { Image(systemName: "forward.end.fill").frame(maxWidth: .infinity, minHeight: 44) }
                    .disabled(!active).accessibilityLabel("다음 곡")
                Button { player.repeatMode = player.repeatMode.nextMode(inFullPlayer: inFullPlayer) } label: { Image(systemName: player.repeatMode == .one ? "repeat.1" : "repeat").foregroundStyle(active && player.repeatMode != .off ? Brand.aqua : AifectDesign.muted).frame(maxWidth: .infinity, minHeight: 44) }
                    .disabled(!active).accessibilityLabel("반복").accessibilityValue(player.repeatMode == .off ? "끔" : player.repeatMode == .all ? "전체 반복" : "한 곡 반복")
            }.buttonStyle(.plain).padding(.vertical, 4)
        }
    }
}

struct PlayerView: View {
    @ObservedObject var player: MusicPlayer
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var detail = false
    var body: some View {
        Group {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let song = player.current {
                        HStack { Text("NOW PLAYING").font(.system(size: 12)).tracking(2).foregroundStyle(AifectDesign.muted); Spacer(); Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }.accessibilityLabel("닫기") }
                        AlbumArtwork(song: song).frame(maxWidth: 380).frame(maxWidth: .infinity)
                        HStack {
                            VStack(alignment: .leading, spacing: 7) { CoverPickTitle(song: song).font(.system(size: 25, weight: .bold)).lineLimit(2); Text(song.credit).font(.system(size: 14)).foregroundStyle(AifectDesign.muted) }
                            Spacer()
                            Button { Task { await model.toggleLike(song) } } label: { Image(systemName: model.likes.contains(where: { $0.id == song.id }) ? "heart.fill" : "heart").foregroundStyle(Brand.pink).frame(width: 44, height: 44) }.accessibilityLabel("좋아요")
                        }.padding(.top, 4)
                        if player.preview { Text("60초 미리 듣기").font(.system(size: 12)).foregroundStyle(Brand.aqua) }
                        SongPlaybackControls(song: song, player: player, inFullPlayer: true)
                        if let error = player.error { RetryCard(message: error) { player.play(song, queue: [song]) } }
                        HStack {
                            SaveMusicButton(song: song, compact: true)
                            Spacer()
                            Button { detail = true } label: { Label("댓글", systemImage: "bubble.left") }.font(.system(size: 14))
                        }
                        SingSongButton(song: song)
                        GiftSheetButton(song: song) { HStack { Label("마음에 드는 음악에 선물하기", systemImage: "gift"); Spacer(); Image(systemName: "chevron.right") }.font(.system(size: 14)).padding(18).background(Brand.card, in: RoundedRectangle(cornerRadius: 18)) }.buttonStyle(.plain)
                        VStack(alignment: .leading, spacing: 18) {
                            Text("LYRICS").font(.system(size: 12)).tracking(2).foregroundStyle(AifectDesign.muted)
                            Text(player.lyric.isEmpty ? "♪" : player.lyric).font(.system(size: 21, weight: .semibold)).foregroundStyle(Brand.aqua).lineLimit(1).frame(height: 30)
                            NavigationLink("전체 가사") { FullLyricsView(song: song).toolbar(.visible, for: .navigationBar) }.font(.system(size: 13))
                        }.frame(maxWidth: .infinity, alignment: .leading).padding(22).background(Brand.card, in: RoundedRectangle(cornerRadius: 20))
                        NavigationLink("재생 대기열") { QueueView(player: player).toolbar(.visible, for: .navigationBar) }
                        if player.preview { Button("로그인하고 전체 듣기") { dismiss(); model.showLogin = true }.buttonStyle(ParityPill()) }
                        Button("재생 종료") { player.close(); dismiss() }.foregroundStyle(AifectDesign.muted).font(.caption).frame(minHeight: 44)
                    }
                }.padding(.horizontal, 24).padding(.bottom, 30)
            }.background(Brand.background).toolbar(.hidden, for: .navigationBar)
                .sheet(isPresented: $detail) {
                    if let song = player.current {
                        NavigationStack { TrackDetailView(song: song) }.environmentObject(model)
                    }
                }
        }.onAppear { model.playerPageVisible = true }.onDisappear { model.playerPageVisible = false }
    }
}

struct MusicShelf: View {
    @EnvironmentObject var model: AppModel
    let title: String
    let songs: [Song]
    var onDetail: ((Song) -> Void)? = nil
    var morePath: String? = nil
    @State private var detail: Song?
    var body: some View {
        if !songs.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    MusicSectionHeading(title: title)
                    if let morePath { NavigationLink { MusicCollectionView(title: title, path: morePath).streamingPage() } label: { Text("더보기").font(.system(size: 12)).frame(minHeight: 44) }.fixedSize() }
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 10) { ForEach(songs) { song in
                        VStack(alignment: .leading, spacing: 5) {
                            CoverArt(song: song, size: 120).onTapGesture { if let onDetail { onDetail(song) } else { detail = song } }
                                .overlay(alignment: .bottomTrailing) { Button { model.player.play(song, queue: songs) } label: { Image(systemName: "play.fill").font(.system(size: 16)).foregroundStyle(.white).frame(width: 44, height: 44).background(Brand.background.opacity(0.82), in: Circle()) }.accessibilityLabel("\(song.title) 재생") }
                            CoverPickTitle(song: song).font(.system(size: 14, weight: .semibold)).lineLimit(1).padding(.top, 4).onTapGesture { if let onDetail { onDetail(song) } else { detail = song } }
                            Text(song.credit).font(.system(size: 11)).foregroundStyle(AifectDesign.muted).lineLimit(1).padding(.bottom, 5)
                        }.frame(width: 120, alignment: .leading).padding(8).background(MusicSurface()).clipShape(RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(AifectDesign.stroke.opacity(0.65), lineWidth: 1))
                    } }
                }
            }.navigationDestination(item: $detail) { TrackDetailView(song: $0) }
        }
    }
}
