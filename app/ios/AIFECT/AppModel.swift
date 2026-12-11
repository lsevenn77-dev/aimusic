import KakaoSDKUser
import KakaoSDKAuth
import SwiftUI
import AuthenticationServices
import CryptoKit

enum AppRoute: Hashable { case player, account, menu, inventory }

struct MessageRoute: Hashable {
    let id: String
    let title: String
    let crew: Bool
}

@MainActor
final class AppModel: NSObject, ObservableObject, ASWebAuthenticationPresentationContextProviding {
    @Published var latest: [Song] = []
    @Published var chart: [Song] = []
    @Published var singable: [Song] = []
    @Published var feed: [Song] = []
    @Published private(set) var coverPickUpdates: [String: CoverPickState] = [:]
    private var pendingCoverPicks = Set<String>()

    func isCoverPicked(_ song: Song) -> Bool {
        guard song.isCover else { return false }
        if let original = song.originalID, let update = coverPickUpdates[original], update.revision >= (song.coverPickRevision ?? 0) {
            return update.coverID == song.id
        }
        return song.isCoverPicked == true
    }

    func readCoverPick(_ song: Song) async throws -> CoverPickState? {
        guard userID != nil, song.canBePicked, let original = song.originalID else { return nil }
        let account = accountRevision
        let value = CoverPickState(try await API.shared.call("/api/tracks/\(Endpoint.pathID(original))/cover-pick", fresh: true))
        try Task.checkCancellation()
        guard account == accountRevision else { throw CancellationError() }
        return value.canManage ? value : nil
    }

    func changeCoverPick(_ song: Song, selection: CoverPickState) async throws -> CoverPickState? {
        guard userID != nil, song.canBePicked, selection.canManage, let original = song.originalID else { return nil }
        let account = accountRevision
        let requestKey = "\(account):\(original)"
        guard pendingCoverPicks.insert(requestKey).inserted else { return nil }
        defer { pendingCoverPicks.remove(requestKey) }
        let removing = selection.coverID == song.id
        let coverID: Any = removing ? (NSNull() as Any) : song.id
        let value = CoverPickState(try await API.shared.call("/api/tracks/\(Endpoint.pathID(original))/cover-pick", method: "PUT",
            body: ["cover_id": coverID, "expected_revision": selection.revision]))
        guard account == accountRevision else { throw CancellationError() }
        coverPickUpdates[original] = value
        notice = removing ? "PICK을 해제했습니다." : "PICK을 저장했습니다."
        return value
    }
    @Published var likes: [Song] = []
    @Published var history: [Song] = []
    @Published var followedProducers = Set<String>()
    private var followRequests = Set<String>()
    @Published var libraryError: String?
    @Published var libraryLoaded = false
    @Published var playlists: [[String: Any]] = []
    @Published var user: [String: Any]?
    @Published private(set) var inboxError: String?
    @Published private(set) var inboxUnread = 0
    @Published private(set) var activityUnread = 0
    var combinedUnread: Int { inboxUnread + activityUnread }
    @Published var inboxConversations: [[String: Any]] = []
    @Published private(set) var inboxCrew: [String: Any]?
    private var inboxLoading = false
    @Published var loading = false
    @Published var error: String?
    @Published var notice: String?
    @Published var visibleChats: Set<UUID> = []
    @Published var visibleWorkspaces: Set<UUID> = []
    @Published var homePlayRequest: String?
    @Published var homeCommunityRequest: String?
    @Published var selectedTab = 0
    @Published var navigationPath = NavigationPath()
    @Published var playerPageVisible = false
    func selectTab(_ tab: Int) {
        var transaction = Transaction(animation: nil)
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            if !navigationPath.isEmpty { navigationPath = NavigationPath() }
            if playerPageVisible { playerPageVisible = false }
            if selectedTab != tab { selectedTab = tab }
        }
    }
    @Published var messagePath: [MessageRoute] = []
    func openCrewMessages(id: String, title: String) {
        guard requireLogin() else { return }
        messagePath = [MessageRoute(id: id, title: title, crew: true)]
        selectedTab = 3
        navigationPath = NavigationPath(messagePath)
    }
    var chatOpen: Bool { !visibleChats.isEmpty }
    @Published var walletRevision = 0
    @Published var profileRevision = 0
    private var likeRequests = Set<String>()
    private var likeRevision = 0
    @Published var showLogin = false
    @Published var providers: [String] = []
    @Published var emailEnabled = false
    @Published var authBusy = false
    let player = MusicPlayer()
    private var authSession: ASWebAuthenticationSession?
    #if DEBUG
    @Published private(set) var macBrowserURL: URL?
    private var macBrowserContinuation: CheckedContinuation<URL, Error>?
    private var macBrowserTicket: String?
    private var macBrowserTimeout: Task<Void, Never>?

    func macBrowserCallback(_ url: URL) {
        guard ProcessInfo.processInfo.isiOSAppOnMac,
              Self.matchesLoginCallback(url, ticket: macBrowserTicket) else { return }
        finishMacBrowserLogin(.success(url))
    }
    static func matchesLoginCallback(_ url: URL, ticket: String?) -> Bool {
        guard let ticket, !ticket.isEmpty, url.scheme == "kr.co.aifect.app", url.host == "auth",
              url.user == nil, url.password == nil, url.port == nil,
              url.path.isEmpty, url.fragment == nil else { return false }
        let values = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.filter { $0.name == "ticket" }
        return values?.count == 1 && values?.first?.value == ticket
    }
    func cancelMacBrowserLogin() {
        finishMacBrowserLogin(.failure(CancellationError()))
    }
    private func finishMacBrowserLogin(_ result: Result<URL, Error>) {
        let continuation = macBrowserContinuation
        macBrowserContinuation = nil; macBrowserTicket = nil; macBrowserURL = nil
        macBrowserTimeout?.cancel(); macBrowserTimeout = nil
        continuation?.resume(with: result)
    }
    private func macBrowserLogin(url: URL, ticket: String) async throws -> URL {
        guard ProcessInfo.processInfo.isiOSAppOnMac, macBrowserContinuation == nil else { throw URLError(.cannotLoadFromNetwork) }
        return try await withCheckedThrowingContinuation { continuation in
            macBrowserContinuation = continuation; macBrowserTicket = ticket; macBrowserURL = url
            macBrowserTimeout = Task { [weak self] in
                do { try await Task.sleep(for: .seconds(600)) } catch { return }
                self?.finishMacBrowserLogin(.failure(URLError(.timedOut)))
            }
            UIApplication.shared.open(url, options: [:]) { [weak self] opened in
                Task { @MainActor in
                    if !opened { self?.finishMacBrowserLogin(.failure(URLError(.cannotOpenFile))) }
                }
            }
        }
    }
    #endif
    private var accountRevision = 0
    private var activityReadRevision = 0
    var userID: String? { user?.string("id") }
    func requireLogin() -> Bool {
        if user == nil { showLogin = true; return false }; return true
    }
    func refresh() async {
        guard !loading else { return }
        loading = true; error = nil
        defer { loading = false }
        do { try await loadMe() } catch { handle(error) }
        // Two requests at a time; primary navigation never waits for secondary shelves.
        let account = accountRevision
        let endpoints = ["/api/catalog?section=tracks&limit=40", "/api/catalog?section=tracks&chart=top", "/api/karaoke", "/api/community"]
        for start in stride(from: 0, to: endpoints.count, by: 2) {
            await withTaskGroup(of: (Int, [Song]?).self) { group in
                for index in start..<min(start + 2, endpoints.count) {
                    let path = endpoints[index]
                    group.addTask { (index, try? await API.shared.call(path, fresh: true).songs()) }
                }
                for await (index, songs) in group {
                    guard !Task.isCancelled, account == accountRevision else { continue }
                    guard let songs else { self.error = "일부 음악을 불러오지 못했어요. 다시 시도해주세요."; continue }
                    switch index { case 0: latest = songs; case 1: chart = songs; case 2: singable = songs; default: feed = songs }
                }
            }
        }
    }
    func loadMe() async throws {
        let version = accountRevision
        let data = try await API.shared.call("/api/me")
        guard version == accountRevision else { return }
        let next = data["user"] as? [String: Any]
        if next?.string("id") != userID { clearPrivate() }
        user = next
        ListeningAds.shared.setAccount(userID, premium: (user?.number("premium_until") ?? 0) > Date().timeIntervalSince1970)
        providers = data["providers"] as? [String] ?? []
        emailEnabled = data["emailEnabled"] as? Bool ?? false
    }
    func refreshInbox() async {
        guard userID != nil, !inboxLoading else { return }
        let version = accountRevision
        inboxLoading = true; defer { inboxLoading = false }
        do {
            let data = try await API.shared.call("/api/dm?notices=unified")
            guard version == accountRevision, !Task.isCancelled else { return }
            let conversations = data.objects("conversations")
            if !NSArray(array: inboxConversations).isEqual(to: conversations) { inboxConversations = conversations }
            let unread = data.int("unread")
            if inboxUnread != unread { inboxUnread = unread }
            let crew = data["crew"] as? [String: Any]
            if !NSDictionary(dictionary: inboxCrew ?? [:]).isEqual(to: crew ?? [:]) { inboxCrew = crew }
            if inboxError != nil { inboxError = nil }
            let readVersion = activityReadRevision
            if let summary = try? await API.shared.call("/api/notifications/summary"), version == accountRevision, readVersion == activityReadRevision, !Task.isCancelled {
                let unread = summary.int("unread")
                if activityUnread != unread { activityUnread = unread }
            }
        } catch { if version == accountRevision, !Task.isCancelled { inboxError = error.localizedDescription } }
    }
    func markActivityRead(through: Int? = nil, ids: [String] = []) async throws {
        guard userID != nil else { throw CancellationError() }
        let version = accountRevision
        activityReadRevision += 1
        let readVersion = activityReadRevision
        let body: [String: Any] = through.map { ["through": $0] } ?? ["ids": ids]
        let result = try await API.shared.call("/api/notifications/read", method: "POST", body: body)
        guard version == accountRevision, !Task.isCancelled else { throw CancellationError() }
        guard readVersion == activityReadRevision else { return }
        // Discard summaries requested before this acknowledgement finished.
        activityReadRevision += 1
        activityUnread = max(0, result.int("unread"))
    }
    func loadLibrary() async {
        guard user != nil else { return }
        let version = accountRevision, likesVersion = likeRevision
        do {
            let library = try await API.shared.call("/api/library")
            guard version == accountRevision else { return }
            if likesVersion == likeRevision && likeRequests.isEmpty { likes = library.songs("likes") }; playlists = library.objects("collections")
            let result = try await API.shared.call("/api/history")
            guard version == accountRevision else { return }
            history = result.songs(); libraryError = nil; libraryLoaded = true
        } catch { if version == accountRevision { if let failure = error as? APIError, [401, 403].contains(failure.status) { likes = []; playlists = []; history = []; libraryLoaded = false }; libraryError = error.localizedDescription } }
    }
    func toggleLike(_ song: Song) async {
        guard requireLogin() else { return }
        let key = "\(accountRevision):\(song.id)"
        guard !likeRequests.contains(key) else { return }
        let version = accountRevision, wasLiked = likes.contains { $0.id == song.id }
        likeRequests.insert(key); likeRevision += 1
        if wasLiked { likes.removeAll { $0.id == song.id } } else { likes.insert(song, at: 0) }
        defer { likeRequests.remove(key); likeRevision += 1 }
        do {
            _ = try await API.shared.call("/api/tracks/\(Endpoint.pathID(song.id))/like", method: wasLiked ? "DELETE" : "PUT", body: [:])
            TrackEngagement.shared.refresh(song.id)
        } catch {
            guard version == accountRevision else { return }
            if wasLiked { if !likes.contains(where: { $0.id == song.id }) { likes.insert(song, at: 0) } }
            else { likes.removeAll { $0.id == song.id } }
            handle(error)
        }
    }
    func loadFollows() async {
        guard let owner = userID else { return }
        do {
            let value = try await API.shared.call("/api/follows")
            guard owner == userID, !Task.isCancelled, followRequests.isEmpty else { return }
            followedProducers = Set(value.objects("follows").filter { $0.string("kind") == "producer" }.map { $0.string("target_id") })
        } catch { /* A failed follow refresh leaves the last known state intact. */ }
    }
    func toggleFollow(_ id: String) async {
        guard requireLogin(), !id.isEmpty, !followRequests.contains(id) else { return }
        let owner = userID, followed = followedProducers.contains(id)
        followRequests.insert(id); defer { followRequests.remove(id) }
        if followed { followedProducers.remove(id) } else { followedProducers.insert(id) }
        do { _ = try await API.shared.call("/api/producers/\(Endpoint.pathID(id))/follow", method: followed ? "DELETE" : "PUT", body: [:]) }
        catch { if owner == userID { if followed { followedProducers.insert(id) } else { followedProducers.remove(id) }; handle(error) } }
    }
    func login(email: String, password: String, name: String, register: Bool) async throws {
        authBusy = true; defer { authBusy = false }
        _ = try await API.shared.call(register ? "/api/auth/register" : "/api/auth/login", method: "POST",
                                      body: ["email": email.trimmingCharacters(in: .whitespacesAndNewlines), "password": password, "name": name])
        try await loadMe(); await loadLibrary(); showLogin = false
    }
    func logout() async {
        authSession?.cancel(); accountRevision += 1
        await PushNotifications.shared.unregister()
        do { _ = try await API.shared.call("/api/auth/logout", method: "POST", body: [:]) }
        catch { notice = "기기에서 로그아웃했습니다. 서버 연결은 확인하지 못했습니다." }
        API.shared.clearSession(); clearPrivate(); user = nil
        ListeningAds.shared.setAccount(nil, premium: false)
    }
    func deleteAccount() async throws {
        _ = try await API.shared.call("/api/account/delete", method: "POST", body: ["confirmation": "DELETE"])
        if let userID { ChatCache.removeAll(owner: userID) }
        authSession?.cancel(); API.shared.clearSession(); clearPrivate(); user = nil
        ListeningAds.shared.setAccount(nil, premium: false)
        notice = "계정을 삭제했습니다. 업로드 파일도 삭제 처리됩니다."
    }
    private func clearPrivate() {
        coverPickUpdates.removeAll()
        pendingCoverPicks.removeAll()
        API.shared.invalidateReads()
        messagePath.removeAll(); navigationPath = NavigationPath(); playerPageVisible = false
        libraryError = nil; libraryLoaded = false; followedProducers = []; followRequests = []
        accountRevision += 1; likeRequests.removeAll(); likeRevision += 1; inboxConversations = []; visibleChats.removeAll(); inboxUnread = 0; activityUnread = 0; inboxCrew = nil; likes = []; playlists = []; history = []; player.close()
    }
    func handle(_ error: Error) {
        if error is CancellationError { return }
        if (error as? APIError)?.status == 401 { API.shared.clearSession(); clearPrivate(); user = nil; showLogin = true }
        notice = error.localizedDescription
    }
    func kakaoLogin(usingTalk: Bool) async throws {
        guard !authBusy else { return }
        authBusy = true
        defer { authBusy = false }
        let accessToken: String = try await withCheckedThrowingContinuation { continuation in
            let completion: (OAuthToken?, Error?) -> Void = { token, error in
                if let token { continuation.resume(returning: token.accessToken) }
                else { continuation.resume(throwing: error ?? CancellationError()) }
            }
            if usingTalk {
                UserApi.shared.loginWithKakaoTalk(completion: completion)
            } else {
                UserApi.shared.loginWithKakaoAccount(completion: completion)
            }
        }
        _ = try await API.shared.call("/api/auth/kakao/token", method: "POST", body: ["accessToken": accessToken])
        try await loadMe()
        await loadLibrary()
        showLogin = false
    }
    func browserLogin(provider: String? = nil, useExternalBrowser: Bool = false) async throws {
        guard !authBusy else { return }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { throw APIError(status: 0, message: "로그인을 시작하지 못했습니다.") }
        let verifier = Data(bytes).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        let challenge = SHA256.hash(data: Data(verifier.utf8)).map { String(format: "%02x", $0) }.joined()
        authBusy = true; defer { authBusy = false }
        let start = try await API.shared.call("/api/auth/mobile/start", method: "POST", body: ["challenge": challenge])
        guard var parts = URLComponents(string: start.string("url")), parts.scheme == "https", parts.host == "aifect.co.kr",
              parts.path == "/api/auth/mobile/browser", !start.string("ticket").isEmpty,
              parts.queryItems?.first(where: { $0.name == "ticket" })?.value == start.string("ticket") else { throw URLError(.badURL) }
        if provider == "apple" { parts.queryItems?.append(URLQueryItem(name: "provider", value: "apple")) }
        guard let url = parts.url else { throw URLError(.badURL) }
        let callback: URL
        #if DEBUG
        if useExternalBrowser && ProcessInfo.processInfo.isiOSAppOnMac {
            callback = try await macBrowserLogin(url: url, ticket: start.string("ticket"))
        } else {
            callback = try await systemBrowserLogin(url: url)
        }
        #else
        callback = try await systemBrowserLogin(url: url)
        #endif
        let ticket = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "ticket" })?.value
        guard callback.scheme == "kr.co.aifect.app", callback.host == "auth", ticket == start.string("ticket") else { throw APIError(status: 0, message: "로그인 응답을 확인할 수 없습니다.") }
        _ = try await API.shared.call("/api/auth/mobile/exchange", method: "POST", body: ["ticket": ticket!, "verifier": verifier])
        try await loadMe(); await loadLibrary(); showLogin = false
    }
    private func systemBrowserLogin(url: URL) async throws -> URL {
        defer { authSession = nil }
        return try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "kr.co.aifect.app") { url, error in
                if let url { continuation.resume(returning: url) }
                else { continuation.resume(throwing: error ?? URLError(.cancelled)) }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = true
            authSession = session
            if !session.start() { continuation.resume(throwing: APIError(status: 0, message: "인증 화면을 열지 못했습니다.")) }
        }
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}
