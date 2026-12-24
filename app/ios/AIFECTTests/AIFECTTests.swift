import XCTest
import SwiftUI
import UIKit
import AVFoundation
import FirebaseCore
@testable import AIFECT


private struct FrameTestState: View {
    @Environment(\.scenePhase) var phase
    @Environment(\.accessibilityReduceMotion) var reduced
    var body: some View {
        Color.clear.onChange(of: phase, initial: true) { _, state in
            print("Frame layers: scene \(state), reduced \(reduced), low power \(ProcessInfo.processInfo.isLowPowerModeEnabled)")
        }
    }
}

final class AIFECTTests: XCTestCase {
    @MainActor func testMyProfileReservesFullFrameFootprint() {
        let model = AppModel()
        let framed: [String: Any] = [
            "profile_frame_display": ["scale": 1.6, "overlay": "/api/product-assets/probe/fallback.webp",
                                      "effect": "/api/product-assets/probe/base.webp"]
        ]
        func measure(_ person: [String: Any], kind: String = "producer", reserve: Bool = true) -> CGSize {
            let photo = ProfilePhoto(person: person, kind: kind, size: 72, showsLevel: false, reservesFrameSpace: reserve)
            let host = UIHostingController(rootView: photo.environmentObject(model))
            return host.sizeThatFits(in: CGSize(width: 300, height: 300))
        }
        let withFrame = measure(framed)
        XCTAssertEqual(withFrame.width, 115.2, accuracy: 0.5)
        XCTAssertEqual(withFrame.height, 115.2, accuracy: 0.5)
        let standard = measure([:])
        XCTAssertEqual(standard.width, 72, accuracy: 0.5)
        XCTAssertEqual(standard.height, 72, accuracy: 0.5)
        XCTAssertEqual(measure(framed, reserve: false).width, 72, accuracy: 0.5)
        XCTAssertEqual(measure(framed, kind: "artist").width, 72, accuracy: 0.5)
        XCTAssertEqual(measure(["profile_frame": "crew-outline"]).width, 72 * 1.26, accuracy: 0.5)
        XCTAssertEqual(measure(["profile_frame_display": ["scale": 1.6]]).width, 72, accuracy: 0.5)
    }

    @MainActor func testFullFramePaintsOnePose() async throws {
        // The still has a blue patch on the left. Both frames of the animated
        // WebP are transparent there and have a moving red patch on the right.
        // Use full RGBA frames with the WebP alpha flag, including transparent
        // pixels around the patch, just like a transparent product animation.
        let blue = try XCTUnwrap(Data(base64Encoded: "UklGRi4AAABXRUJQVlA4TCEAAAAvP8APEA8QMf/zHwy1ABAwGeRvl0kC643o/wTgTpnh/gQA"))
        let red = try XCTUnwrap(Data(base64Encoded: "UklGRqgAAABXRUJQVlA4WAoAAAASAAAAPwAAPwAAQU5JTQYAAAAAAAAAAABBTk1GOgAAAAAAAAAAAD8AAD8AAHgAAAJWUDhMIQAAAC8/wA8QDxDzH/MfDDUBCDA+/ZtqoMB6I/o/AfhUZrgrAQBBTk1GOgAAAAAAAAAAAD8AAD8AAHgAAAJWUDhMIQAAAC8/wA8QDxDzH/MfDLUAEDCZ5G+RWQLrjej/BOBSmeG+BAA="))
        let root = "/api/product-assets/probe/" + UUID().uuidString + "/"
        let still = try Endpoint.url(root + "fallback.webp")
        let motion = try Endpoint.url(root + "base.webp")
        let layer = try Endpoint.url(root + "effect.webp")
        for (url, bytes) in [(still, blue), (motion, red), (layer, red)] {
            let headers = ["Cache-Control":"public, max-age=60", "Content-Type":"image/webp"]
            let response = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: headers))
            await PublicArtworkCache.shared.store(bytes, response: response, for: url)
        }
        let decoded = try await ArtworkRepository.shared.animation(at: motion)
        XCTAssertNotNil(decoded)
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = try XCTUnwrap(scenes.first { $0.activationState == .foregroundActive } ?? scenes.first)
        let previousWindow = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .alert + 1
        let model = AppModel()
        // XCTest's secondary hosting window can be in the background. Drive
        // both scene states explicitly while keeping the same production view.
        func screen(_ effect: URL?, phase: ScenePhase = .active) -> AnyView {
            var display: [String: Any] = ["scale":1.5,"overlay":still.absoluteString]
            if let effect { display["effect"] = effect.absoluteString }
            let face = ProfilePhoto(person: ["profile_frame_display":display], size: 128, showsLevel: false)
            return AnyView(face.frame(width: 230, height: 230).background(Color.black)
                .background(FrameTestState()).environmentObject(model).environment(\.scenePhase, phase))
        }
        let host = UIHostingController(rootView: screen(motion, phase: .background))
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true; window.rootViewController = nil; previousWindow?.makeKey() }
        var referenceCenter: [UInt8]?
        func colors() -> (Int, Int) {
            let view = host.view!
            view.layoutIfNeeded()
            let fmt = UIGraphicsImageRendererFormat()
            fmt.scale = 1
            let size = CGSize(width: 230, height: 230)
            let sample = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in
                let origin = CGPoint(x: 115 - view.bounds.midX, y: 115 - view.bounds.midY)
                view.drawHierarchy(in: CGRect(origin: origin, size: view.bounds.size), afterScreenUpdates: true)
            }
            var pixels = [UInt8](repeating: 0, count: 230*230*4)
            pixels.withUnsafeMutableBytes { pointer in
                let ctx = CGContext(data: pointer.baseAddress, width: 230, height: 230, bitsPerComponent: 8, bytesPerRow: 920,
                                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
                ctx.draw(sample.cgImage!, in: CGRect(origin: .zero, size: size))
            }
            var redCount = 0, blueCount = 0
            for j in stride(from: 0, to: pixels.count, by: 4) {
                if pixels[j] > 205 && pixels[j + 1] < 55 && pixels[j + 2] < 55 { redCount += 1 }
                if pixels[j + 2] > 205 && pixels[j] < 55 && pixels[j + 1] < 55 { blueCount += 1 }
            }
            // Compare the actual profile between the two patches. The host's
            // safe-area margins are outside the photo and can be white.
            var center = [UInt8]()
            for y in 95..<135 {
                let start = (y * 230 + 104) * 4
                center.append(contentsOf: pixels[start..<(start + 22 * 4)])
            }
            if let referenceCenter {
                var difference = 0
                for i in center.indices {
                    difference += abs(Int(center[i]) - Int(referenceCenter[i]))
                }
                XCTAssertLessThan(difference, 3 * center.count, "Animation obscures the profile")
            } else {
                referenceCenter = center
            }
            return (redCount, blueCount)
        }
        try await Task.sleep(for: .milliseconds(900))
        let resting = colors()
        XCTAssertGreaterThan(resting.1, 100)
        XCTAssertEqual(resting.0, 0)
        host.rootView = screen(motion)
        var animated = 0
        for _ in 0..<10 {
            try await Task.sleep(for: .milliseconds(90))
            let pair = colors()
            print("Frame layers: motion sample \(pair)")
            if pair.0 > 100 {
                animated += 1
                XCTAssertEqual(pair.1, 0, "A fallback was painted underneath a complete animation")
            }
        }
        XCTAssertGreaterThan(animated, 2)
        host.rootView = screen(layer)
        var layered = (0,0)
        for _ in 0..<15 {
            try await Task.sleep(for: .milliseconds(120))
            layered = colors()
            if layered.0 > 100 && layered.1 > 100 { break }
        }
        try await Task.sleep(for: .milliseconds(400))
        layered = colors()
        XCTAssertGreaterThan(layered.0, 100)
        XCTAssertGreaterThan(layered.1, 100)
        host.rootView = screen(motion, phase: .background)
        try await Task.sleep(for: .milliseconds(600))
        let stopped = colors()
        XCTAssertEqual(stopped.0, 0)
        XCTAssertGreaterThan(stopped.1, 100)
        print("Frame layers: still \(resting), animation-only samples \(animated), true effect \(layered), stopped \(stopped)")
        for url in [still, motion, layer] { await PublicArtworkCache.shared.remove(url) }
    }

    @MainActor func testPrivateFrameReviewRouting() {
        var data: [String: Any] = ["platform":"ios","type":"frame","expires_at":101,
            "item":["product":["kind":"PROFILE_FRAME"]]]
        for surface in ["my","shop","inventory","profile","messages"] {
            data["surface"] = surface
            XCTAssertTrue(AssetReviewPage.supported(data, at: 100))
            XCTAssertFalse(AssetReviewPage.supported(data, at: 101))
        }
        data["room"] = "/api/product-review/example/room"
        for surface in ["talk","talk-muted","karaoke","karaoke-muted"] {
            data["surface"] = surface
            XCTAssertTrue(AssetReviewPage.supported(data, at: 100))
        }
        data["platform"] = "android"
        XCTAssertFalse(AssetReviewPage.supported(data, at: 100))
        let frame = CatalogFrame(person:["profile_frame_display":["overlay":"/assets/qa/fallback.webp","effect":"/assets/qa/base.webp"]])
        XCTAssertTrue(frame.replacesStill)
        let layered = CatalogFrame(person:["profile_frame_display":["overlay":"/assets/qa/base.webp","effect":"/assets/qa/effect.webp"]])
        XCTAssertFalse(layered.replacesStill)
    }
    func testScenePlaybackRetainsExactBoundariesAndSeekOrder() {
        XCTAssertEqual(WorkSceneTiming(seconds: 0).progress, 1)
        XCTAssertEqual(WorkSceneTiming(seconds: 5.099).step, 0)
        XCTAssertEqual(WorkSceneTiming(seconds: 5.1).progress, 0)
        XCTAssertEqual(WorkSceneTiming(seconds: 5.55).progress, 0.5, accuracy: 0.001)
        XCTAssertEqual(WorkSceneTiming(seconds: 6).progress, 1)
        var start = 0
        var effects = Set<Int>()
        var previous: Int?
        for step in 0..<35 {
            let frame = WorkSceneTiming(seconds: Double(start) / 1000)
            XCTAssertEqual(frame.step, step)
            XCTAssertEqual(frame.elapsed, 0)
            XCTAssertNotEqual(previous, frame.effect.rawValue)
            effects.insert(frame.effect.rawValue)
            previous = frame.effect.rawValue
            start += WorkSceneTiming.intervals[step % 7]
        }
        XCTAssertEqual(effects.count, 7)
        XCTAssertEqual(WorkSceneTiming(seconds: 35.2).step, 7)
        XCTAssertEqual(WorkSceneTiming(seconds: .nan).step, 0)
    }

    func testSceneDraftPreservesLocalBytesWithoutSendingThemAsMetadata() throws {
        let crop=SceneCrop(x:0.25,y:0.75,zoom:2)
        let photos = [WorkScenePhoto(id: "b", name: "둘.webp", localWebP: Data([9, 3]), stagedAt: .now,crop:crop),
                      WorkScenePhoto(id: "a", name: "하나.jpg", url: "/api/tracks/work/scene-photos/a")]
        let restored = try JSONDecoder().decode([WorkScenePhoto].self, from: JSONEncoder().encode(photos))
        XCTAssertEqual(restored, photos)
        XCTAssertEqual(WorkScenePhoto.read(["scene_photos":restored.map(\.payload)]).map(\.crop),[crop,nil])
        XCTAssertEqual(Set(restored[0].payload.keys),["id","name","crop"])
        XCTAssertEqual(crop.frame(CGSize(width:200,height:100),side:100),CGRect(x:-75,y:-75,width:400,height:200))
        XCTAssertEqual(WorkScenePhoto.read([:]), [])
    }

    func testMusicClassificationKeepsLegacyCacheCompatible() throws {
        let song = Song(["id": "music", "genre": "Funk", "genres": ["Funk", "Pop"], "moods": ["energy", "drive"]])
        XCTAssertEqual(song.genres, ["Funk", "Pop"])
        XCTAssertEqual(song.moods, ["energy", "drive"])
        XCTAssertTrue(song.genres.contains("Pop"))
        var cached = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(song)) as? [String: Any])
        cached.removeValue(forKey: "classifiedGenres")
        cached.removeValue(forKey: "classifiedMoods")
        let legacy = try JSONDecoder().decode(Song.self, from: JSONSerialization.data(withJSONObject: cached))
        XCTAssertEqual(legacy.genres, ["Funk"])
        XCTAssertTrue(legacy.moods.isEmpty)
    }
    func testDuetGuideRequiresEveryLineAndBothVoices() {
        XCTAssertNotNil(DuetGuide.validation(lines: ["A", ""], count: 2))
        XCTAssertNotNil(DuetGuide.validation(lines: ["A", "A"], count: 2))
        XCTAssertNotNil(DuetGuide.validation(lines: ["B"], count: 2))
        XCTAssertNil(DuetGuide.validation(lines: ["both"], count: 1))
        XCTAssertNil(DuetGuide.validation(lines: ["A", "B", "both"], count: 3))
        XCTAssertEqual(DuetGuide.nextOwnLine(times: [0, 4, 8], lines: ["A", "B", "both"], elapsed: 1, ownPart: "A"), 2)
        XCTAssertEqual(DuetGuide.nextOwnLine(times: [0, 4, 8], lines: ["A", "B", "both"], elapsed: 1, ownPart: "B"), 1)
        XCTAssertNil(DuetGuide.nextOwnLine(times: [0, 4], lines: [], elapsed: 1, ownPart: "A"))
    }
    @MainActor func testDuetEditorToggleFillAndInheritedGuideIsReadOnly() async {
        let studio = RecordingStudio(song: Song(["id": "song"]), owner: "test")
        studio.words = [(0, "first"), (4, "second")]; studio.duetLines = ["", ""]
        studio.setDuetPart("A", at: 0); XCTAssertEqual(studio.duetLines, ["A", ""])
        studio.setDuetPart("A", at: 0); XCTAssertEqual(studio.duetLines, ["", ""])
        studio.setDuetPart("A", at: 0); studio.fillUnassignedDuetLines()
        XCTAssertEqual(studio.duetLines, ["A", "B"])
        let partner = RecordingStudio(song: Song(["id": "song"]), owner: "test", duetParentID: "first-recording")
        partner.duetLines = ["A", "B"]; partner.setDuetPart("B", at: 0); partner.fillUnassignedDuetLines()
        XCTAssertEqual(partner.duetLines, ["A", "B"]); XCTAssertEqual(partner.ownPart, "B")
        studio.ready = true; studio.duetFirst = true; studio.duetMode = "lyrics"; studio.duetLines = ["A", ""]
        await studio.start()
        XCTAssertFalse(studio.recording); XCTAssertNotNil(studio.error)
    }
    func testChatCacheIsolatesAccountsAndRooms() {
        let owner = "qa-" + UUID().uuidString, other = "qa-" + UUID().uuidString
        defer { ChatCache.remove(owner: owner, path: "/dm/one") }
        ChatCache.write(owner: owner, path: "/dm/one", messages: [["id": "m1", "sequence": 4, "body": "test"]], boundary: 4)
        XCTAssertEqual(ChatCache.read(owner: owner, path: "/dm/one").objects("messages").count, 1)
        XCTAssertTrue(ChatCache.read(owner: other, path: "/dm/one").isEmpty)
        XCTAssertTrue(ChatCache.read(owner: owner, path: "/dm/two").isEmpty)
    }
    func testSocialIdentityDoesNotDisplaySyntheticEmail() {
        XCTAssertEqual(accountIdentity(["email": "kakao-123@identity.aifect.invalid", "provider": "kakao"]), "카카오 계정으로 로그인됨")
        XCTAssertEqual(accountIdentity(["email": "person@example.com", "provider": "email"]), "person@example.com")
    }

    @MainActor func testDevelopmentBrowserCallbackRejectsUnboundAndAmbiguousURLs() {
        let ticket = "expected-single-use-ticket"
        XCTAssertTrue(AppModel.matchesLoginCallback(URL(string: "kr.co.aifect.app://auth?ticket=\(ticket)")!, ticket: ticket))
        for text in [
            "https://auth?ticket=\(ticket)",
            "kr.co.aifect.app://other?ticket=\(ticket)",
            "kr.co.aifect.app://auth?ticket=wrong",
            "kr.co.aifect.app://auth?ticket=\(ticket)&ticket=wrong",
            "kr.co.aifect.app://user@auth?ticket=\(ticket)",
            "kr.co.aifect.app://auth/path?ticket=\(ticket)",
            "kr.co.aifect.app://auth?ticket=\(ticket)#fragment"
        ] { XCTAssertFalse(AppModel.matchesLoginCallback(URL(string: text)!, ticket: ticket), text) }
        XCTAssertFalse(AppModel.matchesLoginCallback(URL(string: "kr.co.aifect.app://auth?ticket=\(ticket)")!, ticket: nil))
    }

    @MainActor func testFirebaseInitializesForAIFECTWithMessagingOptIn() throws {
        let app = try XCTUnwrap(FirebaseApp.app())
        XCTAssertEqual(app.options.googleAppID, "1:974296051201:ios:c4c4b0581df46c44261a00")
        XCTAssertEqual(app.options.projectID, "aifect")
        XCTAssertEqual(app.options.bundleID, "kr.co.aifect.app")
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "FirebaseMessagingAutoInitEnabled") as? Bool, false)
    }
    func testAdCadenceCountsListeningAndExcludesPreview() {
        var cadence = SongAdCadence()
        cadence.finish(heard: 59, duration: 100, preview: false)
        cadence.finish(heard: 100, duration: 100, preview: true)
        XCTAssertEqual(cadence.completed, 0)
        for _ in 0..<5 { cadence.finish(heard: 60, duration: 100, preview: false) }
        XCTAssertTrue(cadence.due)
        cadence.shown(); XCTAssertFalse(cadence.due)
    }
    func testPushRouteRequiresKnownKindRecipientAndTarget() {
        XCTAssertNil(PushDestination(["kind": "unknown", "target": "1", "recipient": "owner"]))
        XCTAssertNil(PushDestination(["kind": "dm", "target": "1"]))
        XCTAssertEqual(PushDestination(["kind": "gift", "target": "track", "recipient": "owner"])?.recipient, "owner")
    }

    func testNoiseCleanerPreservesDrySignalAndSuppressesQuietRumble() throws {
        let dry = VocalNoiseCleaner(rate: 44100), clean = VocalNoiseCleaner(rate: 44100)
        var before = 0.0, after = 0.0
        for i in 0..<44100 {
            let sample = Float(0.003 * sin(2 * Double.pi * 40 * Double(i) / 44100))
            XCTAssertEqual(dry.process(sample, level: 0), sample)
            let output = clean.process(sample, level: 3)
            XCTAssertTrue(output.isFinite)
            if i > 22050 { before += Double(sample * sample); after += Double(output * output) }
        }
        XCTAssertLessThan(after, before * 0.1)
        XCTAssertTrue(clean.process(.nan, level: 4).isFinite)
        var settings = VocalSettings(); settings.select("hall"); settings.offset = -0.12; settings.noise = 3
        XCTAssertEqual(try JSONDecoder().decode(VocalSettings.self, from: JSONEncoder().encode(settings)), settings)
    }
    func testEndpointRejectsExternalMediaAndKeepsQueryEncoded() throws {
        for value in ["//evil.example/song", "https://evil.example/song", "http://aifect.co.kr/stream", "data:audio/wav,test"] {
            XCTAssertThrowsError(try Endpoint.url(value))
        }
        let url = try Endpoint.url("/api/search?q=\(Endpoint.query("노래 & #?"))")
        XCTAssertEqual(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value, "노래 & #?")
        XCTAssertEqual(url.host, "aifect.co.kr")
        XCTAssertEqual(Endpoint.pathID("fef77394-8dd9-4638-9e82-a241b77b738c"), "fef77394-8dd9-4638-9e82-a241b77b738c")
        XCTAssertFalse(try Endpoint.url("/media/\(Endpoint.pathID("original-1"))/cover").absoluteString.contains("%2D"))
    }
    func testCoverWithoutProfilePhotoDoesNotBorrowOriginalArtwork() {
        let song = Song(["id": "cover-1", "title": "곡", "kind": "cover", "original_id": "original-1", "original_has_cover": 1, "original_cover_version": "version", "artist": "AI 가수", "producer": "실제 보컬", "has_ai_artist": 1])
        XCTAssertEqual(song.credit, "실제 보컬")
        XCTAssertNil(song.artURL)
        XCTAssertEqual(song.duration, 0)
    }
    @MainActor func testAPIPropagatesServerErrorAndScopesSession() async throws {
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [MockURLProtocol.self]
        let api = API(configuration: config, cookie: "aifect_session=test-session")
        MockURLProtocol.handler = { request in
            XCTAssertEqual(request.value(forHTTPHeaderField: "Origin"), "https://aifect.co.kr")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Cookie"), "aifect_session=test-session")
            return (401, Data("{\"error\":\"로그인해주세요.\"}".utf8))
        }
        do { _ = try await api.call("/api/library"); XCTFail("Expected rejection") }
        catch let error as APIError { XCTAssertEqual(error.status, 401); XCTAssertEqual(error.message, "로그인해주세요.") }
    }
    func testDraftIsolation() throws {
        let id = "test-" + UUID().uuidString
        let draft = RecordingDraft(id: id, owner: "test-owner", song: Song(["id": "song", "title": "테스트"]), date: Date(), length: 2)
        try FileManager.default.createDirectory(at: draft.directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: draft.directory) }
        try JSONEncoder().encode(draft).write(to: draft.directory.appendingPathComponent("draft.json"))
        XCTAssertTrue(RecordingDraft.list(owner: "test-owner").contains(where: { $0.id == id }))
        XCTAssertFalse(RecordingDraft.list(owner: "other-owner").contains(where: { $0.id == id }))
    }
    @MainActor func testCoverSubmissionRecoversAmbiguousCompletionWithoutDuplicates() async throws {
        let draft = RecordingDraft(id: "test-" + UUID().uuidString, owner: "owner", song: Song(["id": "original"]), date: Date(), length: 1)
        try FileManager.default.createDirectory(at: draft.directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: draft.directory) }
        let audio = draft.directory.appendingPathComponent("test.wav")
        try Data(repeating: 0, count: 128).write(to: audio)
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [MockURLProtocol.self]
        let api = API(configuration: config, cookie: "")
        var createCount = 0, uploadCount = 0, completeCount = 0
        MockURLProtocol.handler = { request in
            switch request.url!.path {
            case "/api/me": return (200, Data("{\"user\":{\"id\":\"owner\"}}".utf8))
            case "/api/covers": createCount += 1; return (201, Data("{\"id\":\"cover\"}".utf8))
            case "/api/uploads/cover/audio": uploadCount += 1; return (200, Data("{}".utf8))
            case "/api/uploads/cover/complete": completeCount += 1; return (500, Data("{\"error\":\"응답 실패\"}".utf8))
            case "/api/studio/tracks/cover": return (200, Data("{\"profile\":{\"status\":\"queued\"}}".utf8))
            default: XCTFail("Unexpected request"); return (404, Data("{}".utf8))
            }
        }
        do { _ = try await CoverPublisher.submit(draft: draft, audio: audio, description: "", ownVoice: false, rights: true, api: api); XCTFail("Consent must be required") } catch {}
        XCTAssertEqual(createCount, 0)
        do { _ = try await CoverPublisher.submit(draft: draft, audio: audio, description: "", ownVoice: true, rights: true, api: api); XCTFail("Expected simulated network failure") } catch {}
        let id = try await CoverPublisher.submit(draft: draft, audio: audio, description: "", ownVoice: true, rights: true, api: api)
        XCTAssertEqual(id, "cover"); XCTAssertEqual(createCount, 1); XCTAssertEqual(uploadCount, 1); XCTAssertEqual(completeCount, 1)
    }
    @MainActor func testOriginalUploadRestoresAfterLostCompletionWithoutDuplicate() async throws {
        let owner = "test-original-" + UUID().uuidString
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("OriginalUploads").appendingPathComponent(owner)
        let audio = FileManager.default.temporaryDirectory.appendingPathComponent(owner + ".wav")
        defer { try? FileManager.default.removeItem(at: folder); try? FileManager.default.removeItem(at: audio); MockURLProtocol.handler = nil }
        try Data(repeating: 0, count: 128).write(to: audio)
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [MockURLProtocol.self]
        let api = API(configuration: config, cookie: "")
        var creates = 0, uploads = 0, completions = 0
        MockURLProtocol.handler = { request in
            switch request.url!.path {
            case "/api/uploads": creates += 1; return (201, Data("{\"id\":\"original-test\"}".utf8))
            case "/api/studio/tracks/original-test": return (200, try JSONSerialization.data(withJSONObject: ["profile": ["status": completions == 0 ? "uploading" : "queued"]]))
            case "/api/uploads/original-test/audio": uploads += 1; return (200, Data("{}".utf8))
            case "/api/uploads/original-test/complete": completions += 1; throw URLError(.networkConnectionLost)
            default: XCTFail("Unexpected request"); return (404, Data("{}".utf8))
            }
        }
        let first = OriginalUpload(); XCTAssertNil(first.restore(account: owner))
        let failed = await first.submit(file: audio, metadata: [:], account: owner, api: api)
        XCTAssertNil(failed)
        let resumed = OriginalUpload(); let frozen = try XCTUnwrap(resumed.restore(account: owner))
        let result = await resumed.submit(file: frozen, metadata: [:], account: owner, api: api)
        XCTAssertEqual(result, "original-test")
        XCTAssertEqual(creates, 1); XCTAssertEqual(uploads, 1); XCTAssertEqual(completions, 1)
        XCTAssertTrue(resumed.submitted)
    }
    @MainActor func testOriginalCoverSurvivesLostResponseAndUsesFrozenFileOnRetry() async throws {
        let owner = "test-original-" + UUID().uuidString
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("OriginalUploads").appendingPathComponent(owner)
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(owner + ".wav")
        defer { try? FileManager.default.removeItem(at: folder); try? FileManager.default.removeItem(at: file); MockURLProtocol.handler = nil }
        try Data(repeating: 0, count: 128).write(to: file)
        let cover = Data(repeating: 17, count: 200)
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [MockURLProtocol.self]
        let api = API(configuration: config, cookie: "")
        var creates = 0, covers = 0, completed = false
        MockURLProtocol.handler = { request in
            switch request.url!.path {
            case "/api/uploads": creates += 1; return (201, Data("{\"id\":\"cover-retry\"}".utf8))
            case "/api/studio/tracks/cover-retry": return (200, Data("{\"profile\":{\"status\":\"uploading\"}}".utf8))
            case "/api/uploads/cover-retry/audio": return (200, Data("{}".utf8))
            case "/api/uploads/cover-retry/cover":
                var body = request.httpBody ?? Data()
                if let stream = request.httpBodyStream { stream.open(); defer { stream.close() }; var buffer = [UInt8](repeating: 0, count: 4096); while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; body.append(buffer, count: n) } }
                XCTAssertEqual(body, cover); XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "image/webp")
                covers += 1; if covers == 1 { throw URLError(.networkConnectionLost) }; return (200, Data("{}".utf8))
            case "/api/uploads/cover-retry/complete": completed = true; return (200, Data("{}".utf8))
            default: XCTFail("Unexpected endpoint"); return (404, Data())
            }
        }
        let first = OriginalUpload(); _ = first.restore(account: owner)
        let failed = await first.submit(file: file, metadata: [:], account: owner, cover: cover, api: api)
        XCTAssertNil(failed); XCTAssertFalse(completed)
        let resumed = OriginalUpload(); let stored = try XCTUnwrap(resumed.restore(account: owner))
        let result = await resumed.submit(file: stored, metadata: [:], account: owner, cover: Data([99]), api: api)
        XCTAssertEqual(result, "cover-retry"); XCTAssertEqual(creates, 1); XCTAssertEqual(covers, 2); XCTAssertTrue(completed)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.appendingPathComponent("cover.webp").path))
    }
    func testOfflineMixProducesFiniteStereoAudioAndCorrectLength() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1)!
        for name in ["voice.wav", "backing.m4a"] {
            let url = folder.appendingPathComponent(name == "backing.m4a" ? "backing.wav" : name)
            let file = try AVAudioFile(forWriting: url, settings: format.settings)
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 44100)!
            buffer.frameLength = 44100
            for i in 0..<44100 { buffer.floatChannelData![0][i] = Float(sin(Double(i) * 2 * .pi * 440 / 44100)) * 0.1 }
            try file.write(from: buffer)
        }
        let waveform = try AudioMixer.waveform(url: folder.appendingPathComponent("voice.wav"))
        XCTAssertEqual(waveform.count, 96)
        XCTAssertTrue(waveform.allSatisfy { $0.isFinite && $0 >= 0 && $0 <= 1 })
        XCTAssertGreaterThan(waveform.max() ?? 0, 0)
        // AVAudioFile reads the file header, so a WAV fixture can stand in for decoded backing audio.
        try FileManager.default.copyItem(at: folder.appendingPathComponent("backing.wav"), to: folder.appendingPathComponent("backing.m4a"))
        for offset in [-0.05, 0.0, 0.1] {
            let result = try AudioMixer.render(folder: folder, duration: 1, voice: 0.8, backing: 0.5, reverb: 12, offset: offset)
            let file = try AVAudioFile(forReading: result)
            XCTAssertEqual(file.length, 44100)
            XCTAssertEqual(file.processingFormat.channelCount, 2)
            let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 44100)!
            try file.read(into: buffer)
            let samples = Array(UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength)))
            XCTAssertTrue(samples.allSatisfy(\.isFinite))
            XCTAssertGreaterThan(samples.map { abs($0) }.max() ?? 0, 0.01)
        }
    }
}
