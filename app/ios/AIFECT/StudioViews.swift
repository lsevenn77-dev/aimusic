import SwiftUI
import PhotosUI
import UIKit

private struct StudioSelection: Identifiable {
    let id = UUID()
    let song: Song
    let owner: String
    var draft: RecordingDraft?
    var duetParentID: String?
}

struct SingView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var query = ""
    @State private var genre = "전체"
    @State private var drafts: [RecordingDraft] = []
    private var showDrafts: Bool
    init(initialShowDrafts: Bool = false) { showDrafts = initialShowDrafts }
    private var tracks: [Song] { model.singable.filter { (genre == "전체" || $0.genres.contains(genre)) && (query.isEmpty || $0.title.localizedCaseInsensitiveContains(query) || $0.credit.localizedCaseInsensitiveContains(query)) } }
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 6) {
                    HStack(spacing: 12) {
                        Image(systemName: "magnifyingglass").foregroundStyle(AifectDesign.muted)
                        TextField("부르고 싶은 노래 찾기", text: $query).font(.subheadline).submitLabel(.search)
                    }.padding(.horizontal, 16).frame(minHeight: 54).overlay(Capsule().stroke(AifectDesign.muted.opacity(0.8), lineWidth: 1))
                    NavigationLink(value: AppRoute.menu) { Image(systemName: "line.3.horizontal").font(.title2).foregroundStyle(StreamStyle.purple).frame(width: 44, height: 44) }.accessibilityLabel("전체 메뉴")
                }
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("지금, 노래해보세요").font(.title2.bold())
                        Text("좋아하는 곡을 부르고\n당신의 목소리를 들려주세요").font(.subheadline).foregroundStyle(AifectDesign.secondaryText)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                    Image("StreamingMicrophone").resizable().scaledToFit().frame(width: 80, height: 84).accessibilityHidden(true)
                }.padding(16).background(LinearGradient(colors: [Color(aifectHex: 0x39277B), Color(aifectHex: 0x2A356E)], startPoint: .leading, endPoint: .trailing), in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(StreamStyle.purple.opacity(0.5), lineWidth: 1))
                if typeSize.isAccessibilitySize { VStack(spacing: 8) { solo; duet } }
                else { HStack(alignment: .top, spacing: 8) { solo; duet } }
                StreamingHeading(title: "녹음 이어 하기") { RecordingDraftsView() }
                NavigationLink { RecordingDraftsView().streamingPage() } label: {
                    StreamingEntry(title: drafts.first?.song.title ?? "저장된 녹음이 없어요", caption: model.userID == nil ? "로그인하고 내 초안을 확인하세요" : "이 기기에 저장한 초안을 이어서 편집해요", icon: "mic", color: StreamStyle.purple)
                }.buttonStyle(.plain).accessibilityIdentifier("sing-drafts")
                Text("추천 곡").font(.headline).padding(.top, 4)
                ParityChips(items: ["전체"] + musicGenreOptions, selection: $genre, accent: Color(aifectHex: 0xBFB8FF), filled: true)
                ForEach(tracks.prefix(query.isEmpty && genre == "전체" ? 6 : tracks.count)) { StreamingSongRow(song: $0, queue: tracks, sing: true) }
                if tracks.isEmpty && !model.loading { ContentUnavailableView("조건에 맞는 곡이 없어요", systemImage: "mic", description: Text("다른 장르나 제목으로 찾아보세요.")) }
                if let error = model.error { RetryCard(message: error) { Task { await model.refresh() } } }
                Text("노래로 더 만나기").font(.headline).padding(.top, 12)
                NavigationLink { CoverRankingView(initialPeriod: "week").streamingPage() } label: { StreamingEntry(title: "커버 랭킹", caption: "사람들이 함께 듣는 목소리", icon: "trophy") }.buttonStyle(.plain)
                NavigationLink { MusicCollectionView(title: "새로 올라온 목소리", path: "/api/community?kind=cover").streamingPage() } label: { StreamingEntry(title: "새로 올라온 목소리", caption: "솔로 · 듀엣 커버 둘러보기", icon: "waveform", color: StreamStyle.cyan) }.buttonStyle(.plain)
            }.padding(14).padding(.bottom, 16)
        }.scrollDismissesKeyboard(.interactively)
            .onSubmit { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
            .task(id: model.userID) { drafts = model.userID.map { RecordingDraft.list(owner: $0) } ?? [] }
            .onAppear { drafts = model.userID.map { RecordingDraft.list(owner: $0) } ?? [] }
            .refreshable { await model.refresh(); drafts = model.userID.map { RecordingDraft.list(owner: $0) } ?? [] }
    }
    private var solo: some View {
        NavigationLink { SingCatalogView().streamingPage() } label: { StreamingActionTile(title: "바로 부르기", caption: "내 목소리로 완성하는 곡", icon: "mic.fill", color: StreamStyle.cyan) }.buttonStyle(.plain)
    }
    private var duet: some View {
        NavigationLink { DuetInvitationsView().streamingPage() } label: { StreamingActionTile(title: "듀엣 참여하기", caption: "함께 부르는 새로운 경험", icon: "person.2.fill", color: Brand.pink) }.buttonStyle(.plain)
    }
}

struct SingCatalogView: View {
    @EnvironmentObject private var model: AppModel
    @State private var query = ""
    @State private var genre = "전체"
    private var songs: [Song] { model.singable.filter { (genre == "전체" || $0.genres.contains(genre)) && (query.isEmpty || $0.title.localizedCaseInsensitiveContains(query) || $0.credit.localizedCaseInsensitiveContains(query)) } }
    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                ParityChips(items: ["전체"] + musicGenreOptions, selection: $genre, accent: Color(aifectHex: 0xBFB8FF), filled: true)
                if let error = model.error { RetryCard(message: error) { Task { await model.refresh() } } }
                ForEach(songs) { StreamingSongRow(song: $0, queue: songs, sing: true) }
                if songs.isEmpty && !model.loading { ContentUnavailableView("부를 곡을 찾지 못했어요", systemImage: "magnifyingglass") }
            }.padding(14)
        }.navigationTitle("부를 곡 찾기").searchable(text: $query, prompt: "곡 · 가수 검색").refreshable { await model.refresh() }
    }
}

struct DuetInvitationsView: View {
    @EnvironmentObject private var model: AppModel
    @State private var songs: [Song] = []
    @State private var error: String?
    @State private var loading = true
    var body: some View {
        ScrollView {
            LazyVStack(spacing: 14) {
                if loading { ProgressView() }
                if let error { RetryCard(message: error) { Task { await load() } } }
                ForEach(songs) { song in CommunityMusicCard(song: song, queue: songs, duetInvitation: true) }
                if !loading && error == nil && songs.isEmpty { ContentUnavailableView("참여를 기다리는 듀엣이 없어요", systemImage: "person.2", description: Text("부를 곡에서 듀엣 첫 파트를 남겨보세요.")); NavigationLink("첫 파트 녹음하기") { SingCatalogView() } }
            }.padding(14)
        }.streamingPage().navigationTitle("듀엣 참여하기").task(id: model.userID) { await load() }.refreshable { await load() }
    }
    private func load() async {
        loading = true; error = nil
        do { let songs = try await API.shared.call("/api/duets").songs(); try Task.checkCancellation(); self.songs = songs; loading = false }
        catch is CancellationError {} catch { if !Task.isCancelled { self.error = error.localizedDescription; loading = false } }
    }
}

struct DuetJoinButton: View {
    @EnvironmentObject private var model: AppModel
    let partner: Song
    @State private var selection: StudioSelection?
    @State private var busy = false
    @State private var error: String?
    var body: some View {
        Button("듀엣 참여", systemImage: "person.2.fill") { Task { await join() } }.buttonStyle(StreamingJoinStyle()).disabled(busy)
            .fullScreenCover(item: $selection) { target in StudioView(studio: RecordingStudio(song: target.song, owner: target.owner, duetParentID: target.duetParentID)) }
            .alert("듀엣 참여", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("확인", role: .cancel) {} } message: { Text(error ?? "") }
    }
    private func join() async {
        guard model.requireLogin(), let owner = model.userID, !busy else { return }
        busy = true; defer { busy = false }
        do {
            let data = try await API.shared.call("/api/duets/\(Endpoint.pathID(partner.id))")
            let song = Song(data.object("track"))
            guard owner == model.userID, !Task.isCancelled else { return }
            guard !song.id.isEmpty else { throw APIError(status: 0, message: "듀엣 정보를 다시 불러와 주세요.") }
            model.player.pause(); selection = StudioSelection(song: song, owner: owner, duetParentID: partner.id)
        } catch { self.error = error.localizedDescription }
    }
}

struct StudioView: View {
    @EnvironmentObject var model: AppModel
    @StateObject var studio: RecordingStudio
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var confirmClose = false
    @State private var ownVoice = false
    @State private var rights = false
    @State private var duetConsent = false
    @State private var afterWithdrawal = false
    @State private var listeningPhotoItem: PhotosPickerItem?
    @State private var preparingListeningPhoto = false
    @State private var listeningPhotoMessage: String?
    @State private var draftSaved = false
    @State private var publishing = false
    @State private var published = false
    @State private var confirmPublish = false
    @State private var showDuetEditor = false
    @State private var showLyrics = false
    @State private var microphoneExpanded = false
    @State private var vocalExpanded = false
    @State private var syncExpanded = true
    @State private var publishingExpanded = true
    @State private var duetExpanded = false
    @State private var focusLyrics = 0
    @State private var uploadProgress: Double? = nil
    @State private var publishTask: Task<Void, Never>?
    @FocusState private var editingDescription: Bool
    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(spacing: 24) {
                        if studio.reviewing && publishingExpanded {
                            HStack(spacing: 8) {
                                if let bytes = studio.listeningPhoto, let image = UIImage(data: bytes) {
                                    Image(uiImage: image).resizable().scaledToFill().frame(width: 38, height: 38).clipShape(RoundedRectangle(cornerRadius: 7))
                                } else { CoverArt(song: studio.song, size: 38) }
                                Text(studio.song.title).font(.headline).lineLimit(2)
                                Text(studio.duetParentID != nil || studio.draft?.duetFirst == true ? "듀엣" : "솔로 커버").font(.caption).foregroundStyle(Brand.pink)
                                Spacer(minLength: 0)
                                VStack(alignment: .trailing, spacing: 3) {
                                    Text("녹음 길이").font(.caption2).foregroundStyle(.secondary)
                                    Text(timeLabel(studio.draft?.length ?? 0)).font(.subheadline.bold()).monospacedDigit()
                                }
                            }
                        } else {
                            HStack(spacing: 16) { CoverArt(song: studio.song, size: 72); VStack(alignment: .leading, spacing: 6) { Text(studio.song.title).font(.title3.bold()); Text(studio.song.credit).foregroundStyle(.secondary) }; Spacer() }
                            Text(studio.draft == nil ? "이어폰을 연결하면 반주가 마이크에 섞이는 것을 줄일 수 있어요." : "초안이 이 기기에 저장되어 있습니다.").font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                        }
                        if studio.processing {
                            VStack(spacing: 8) {
                                if let progress = studio.progress { ProgressView(value: progress); Text("\(studio.processingTitle) · \(Int(progress * 100))%").monospacedDigit() }
                                else { ProgressView(studio.processingTitle) }
                                Text("초안과 원본 녹음은 기기에 보관됩니다.").font(.caption).foregroundStyle(.secondary)
                            }.padding().accessibilityIdentifier("audio-progress")
                        }
                        if let error = studio.error {
                            RetryCard(message: error) { Task { if !studio.ready { await studio.prepare() } else { studio.error = nil } } }
                        }
                        if !studio.reviewing {
                            DisclosureGroup("녹음 방식 · 듀엣", isExpanded: $duetExpanded) {
                            if !studio.recording && studio.duetParentID == nil {
                                Toggle("듀엣 첫 파트로 녹음", isOn: $studio.duetFirst)
                                if studio.duetFirst {
                                    Button("듀엣 파트 나누기") { showDuetEditor = true }.buttonStyle(.bordered)
                                    if let issue = studio.guideIssue { Text(issue).font(.caption).foregroundStyle(Brand.pink) }
                                }
                            }
                            if studio.duetParentID != nil {
                                Button("듀엣 파트 보기") { showDuetEditor = true }.buttonStyle(.bordered)
                                Button(studio.partnerPreviewing ? "미리듣기 멈춤" : "상대 파트 미리듣기") { studio.togglePartnerPreview() }.buttonStyle(.bordered).disabled(studio.recording || studio.starting || studio.processing)
                            }
                            }
                            VStack(spacing: 16) {
                                Text(timeLabel(studio.elapsed)).font(.system(size: 48, weight: .light, design: .monospaced)).foregroundStyle(Brand.aqua)
                                ProgressView(value: Double(studio.level), total: 1).tint(Brand.aqua).accessibilityLabel("마이크 입력 레벨")
                                if studio.words.isEmpty { Text("음악에 맞춰 자유롭게 불러보세요").foregroundStyle(.secondary).padding(24) }
                                else { StudioLyricWheel(studio: studio) }
                                Button("가사 / 구간 선택해서 부르기") { if studio.recording { studio.finish() }; showLyrics = true }.font(.subheadline).disabled(studio.processing || studio.countdown > 0)
                                if studio.draft != nil {
                                    Text("녹음을 보관했어요. 아래에서 바로 다시 시작하거나 확인할 수 있어요.").font(.caption).foregroundStyle(Brand.aqua)
                                }
                            }.padding(16).background(Brand.card, in: RoundedRectangle(cornerRadius: 18)).id("recording-lyrics")
                            microphoneControls
                            StudioVocalControls(studio: studio, recording: true, expanded: $vocalExpanded)
                                .padding(20).background(Brand.card, in: RoundedRectangle(cornerRadius: 22))
                                .disabled(studio.processing).id("vocal-settings")
                        } else {
                            if !publishingExpanded {
                            VStack(alignment: .leading, spacing: 20) {
                                Text("녹음이 완료되었습니다!").font(.title2.bold())
                                Text("후작업을 진행해 주세요.").foregroundStyle(.secondary)
                                RecordingWaveform(samples: studio.waveform)
                                Slider(value: Binding(get: { studio.previewPosition }, set: { studio.seekPreview($0) }), in: 0...max(0.1, studio.draft?.length ?? 0)).accessibilityLabel("녹음 재생 위치")
                                HStack {
                                    Text("\(timeLabel(studio.previewPosition)) / \(timeLabel(studio.draft?.length ?? 0))").monospacedDigit().font(.caption)
                                    Spacer()
                                    Button { studio.seekPreview(studio.previewPosition - 5) } label: { Image(systemName: "gobackward.5") }.accessibilityLabel("5초 뒤로")
                                    Button { studio.togglePreview() } label: { Label(studio.previewing ? "일시정지" : "바로 듣기", systemImage: studio.previewing ? "pause.fill" : "play.fill") }.accessibilityIdentifier("recording-preview")
                                    Button { studio.seekPreview(studio.previewPosition + 5) } label: { Image(systemName: "goforward.5") }.accessibilityLabel("5초 앞으로")
                                }.disabled(studio.processing)
                                Text("재생 중 설정을 바꾸면 지금 듣는 구간에 바로 적용됩니다.").font(.caption).foregroundStyle(Brand.aqua)
                                Button("가사 구간 다시 부르기 · 다른 구간은 유지") { showLyrics = true }.disabled(studio.processing || publishing)
                                DisclosureGroup("1. 싱크 조절", isExpanded: $syncExpanded) {
                                Text("내 목소리와 반주의 싱크를 맞춰주세요.").font(.subheadline).foregroundStyle(.secondary)
                                HStack { Text("-300ms"); Spacer(); Text("\(Int(studio.sync * 1000))ms").foregroundStyle(.primary); Spacer(); Text("+800ms") }.font(.caption).foregroundStyle(.secondary).monospacedDigit()
                                Slider(value: $studio.sync, in: -0.3...0.8, step: 0.005).tint(Brand.pink).accessibilityLabel("목소리 싱크")
                                }
                                StudioVolumeBalance(studio: studio)
                                StudioVocalControls(studio: studio, recording: false, expanded: $vocalExpanded)
                                HStack {
                                    Button(studio.previewing ? "일시정지" : "이 위치부터 듣기") { studio.togglePreview() }.buttonStyle(.bordered)
                                    Button("WAV 만들기") { Task { await studio.mix(preview: false) } }.buttonStyle(.borderedProminent)
                                }.disabled(studio.processing)
                                if let url = studio.exportURL {
                                    ShareLink(item: url) { Label("완성한 WAV 저장 / 공유", systemImage: "square.and.arrow.up") }
                                    Text("마지막으로 합성한 설정의 파일입니다. 설정을 바꿨다면 WAV를 다시 만들어주세요.").font(.caption).foregroundStyle(.secondary)
                                }
                            }.padding(22).background(Brand.card, in: RoundedRectangle(cornerRadius: 24)).disabled(studio.processing || publishing)
                            }
                            if !publishingExpanded {
                                Button("다시 부르기") { Task { published = false; ownVoice = false; rights = false; duetConsent = false; afterWithdrawal = false; await studio.newTake() } }.buttonStyle(.bordered).disabled(studio.processing || publishing)
                            }
                            DisclosureGroup("게시 설정", isExpanded: $publishingExpanded) {
                            VStack(alignment: .leading, spacing: 16) {
                                if draftSaved { Label("초안과 설정을 저장했어요", systemImage: "checkmark.circle").font(.caption).foregroundStyle(Brand.aqua) }
                                if published {
                                    Label("서버에 제출했습니다", systemImage: "checkmark.circle.fill").foregroundStyle(Brand.aqua)
                                    Text("음원 처리가 완료되면 공개됩니다. 초안과 원본 녹음은 기기에 남아 있습니다.").font(.subheadline).foregroundStyle(.secondary)
                                } else {
                                    Text("미리보기").font(.headline)
                                    WorkListeningStage(template: studio.listeningTemplate,
                                        photo: studio.listeningPhoto.flatMap { UIImage(data: $0) },
                                        path: studio.duetParentID == nil ? studio.song.listeningArtworkPath : nil,
                                        position: studio.previewPosition, duration: studio.draft?.length ?? 0, playing: studio.previewing,
                                        caption: studio.words.last(where: { $0.0 <= studio.previewPosition })?.1 ?? "",
                                        play: { studio.togglePreview() }, seek: { studio.seekPreview($0) }, scenePhotos: studio.scenePhotos,
                                        previewSceneID: $studio.previewSceneID, readScenePosition: { studio.scenePosition })
                                    WorkAppearanceFields(photo: studio.listeningPhoto.flatMap { UIImage(data: $0) },
                                        path: studio.duetParentID == nil ? studio.song.listeningArtworkPath : nil,
                                        selection: $listeningPhotoItem, template: $studio.listeningTemplate,
                                        scenePhotos: $studio.scenePhotos, previewSceneID: $studio.previewSceneID,
                                        sceneBusyChanged: { busy in
                                            if busy && studio.previewing { studio.togglePreview() }
                                            studio.scenePhotoBusy = busy
                                        }).disabled(publishing || studio.processing)
                                    if let message = listeningPhotoMessage ?? studio.listeningPhotoIssue { Text(message).font(.caption).foregroundStyle(.secondary) }
                                    TextField("한마디 (선택)", text: $studio.listeningNote, axis: .vertical).textFieldStyle(.roundedBorder).focused($editingDescription)
                                        .onChange(of: studio.listeningNote) { _, text in if text.count > 1000 { studio.listeningNote = String(text.prefix(1000)) } }
                                    Divider()
                                    HStack {
                                        Text("게시 전 동의").font(.headline)
                                        Spacer()
                                        Toggle("전체 동의", isOn: Binding(get: {
                                            ownVoice && rights && (studio.draft?.duetFirst != true || duetConsent)
                                        }, set: { checked in
                                            ownVoice = checked; rights = checked
                                            if studio.draft?.duetFirst == true { duetConsent = checked }
                                        })).fixedSize()
                                    }
                                    if studio.draft?.duetFirst == true || studio.draft?.duetParentID != nil {
                                        Toggle(WorkCollaboration.consentText, isOn: $afterWithdrawal)
                                    }
                                    Toggle("내가 직접 부른 녹음입니다", isOn: $ownVoice)
                                    Toggle("공개할 권리가 있으며 게시에 동의합니다", isOn: $rights)
                                    if studio.draft?.duetFirst == true { Toggle("다른 사람이 이 녹음에 목소리를 더하는 데 동의합니다", isOn: $duetConsent) }
                                    Text("현재 음량·리버브·싱크 설정으로 합성해 공개합니다. 재시도할 때는 처음 제출한 파일을 사용합니다.").font(.caption).foregroundStyle(.secondary)
                                    if publishing {
                                        if let uploadProgress { ProgressView(value: uploadProgress); Text("업로드 \(Int(uploadProgress * 100))%").font(.caption).monospacedDigit() }
                                        else if !studio.processing { ProgressView("서버에서 업로드 확인 중…") }
                                    }
                                    HStack(spacing: 7) {
                                        Button("녹음 편집") { publishingExpanded = false }.buttonStyle(CatalogButtonStyle())
                                        Spacer(minLength: 0)
                                        Button("초안 저장") {
                                            do { try studio.preserveDraftSettings(); draftSaved = true } catch { studio.error = error.localizedDescription }
                                        }.buttonStyle(CatalogButtonStyle())
                                        Button(publishing ? "제출 중…" : "게시하기") { confirmPublish = true }
                                            .buttonStyle(CatalogButtonStyle(filled: true)).disabled(!ownVoice || !rights || ((studio.draft?.duetFirst == true || studio.draft?.duetParentID != nil) && !afterWithdrawal) || (studio.draft?.duetFirst == true && !duetConsent) || preparingListeningPhoto || studio.listeningPhotoIssue != nil)
                                    }.disabled(publishing || studio.processing)
                                }
                            }
                            }.padding(22).background(Brand.card, in: RoundedRectangle(cornerRadius: 24))
                        }
                    }.padding(20)
                }.accessibilityIdentifier("studio-content").scrollDismissesKeyboard(.interactively).simultaneousGesture(TapGesture().onEnded { editingDescription = false })
                .onChange(of: focusLyrics) { _, _ in
                    microphoneExpanded = false; vocalExpanded = false; duetExpanded = false
                    withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("recording-lyrics", anchor: .top) }
                }
            }.background(StudioAtmosphere()).navigationTitle(studio.reviewing ? (publishingExpanded ? "게시 설정" : "녹음 편집") : "녹음 스튜디오").navigationBarTitleDisplayMode(.inline)
                .safeAreaInset(edge: .bottom) {
                    if !studio.reviewing && !studio.processing && !publishing {
                        recordingControls.padding(14).frame(maxWidth: .infinity).background(Brand.card)
                    } else if studio.processing || publishing {
                        VStack(spacing: 6) {
                            if let progress = studio.progress ?? uploadProgress {
                                ProgressView(value: progress)
                                Text(progressLabel(progress)).font(.caption.bold()).monospacedDigit()
                            } else { ProgressView(studio.processing ? studio.processingTitle : "서버 확인 중…") }
                            Text("원본 녹음은 기기에 보관됩니다").font(.caption2).foregroundStyle(.secondary)
                        }.padding(14).frame(maxWidth: .infinity).background(Brand.card).accessibilityIdentifier("pinned-audio-progress")
                    }
                }
                .onChange(of: studio.reviewing, initial: true) { _, reviewing in vocalExpanded = reviewing }
                .task(id: listeningPhotoItem) {
                    guard let selection = listeningPhotoItem else { return }
                    preparingListeningPhoto = true; listeningPhotoMessage = nil
                    defer { if selection == listeningPhotoItem { preparingListeningPhoto = false } }
                    do {
                        guard let raw = try await selection.loadTransferable(type: Data.self) else { throw URLError(.cannotDecodeContentData) }
                        let photo = try WorkListeningAssets.validJPEG(raw)
                        try Task.checkCancellation()
                        if selection == listeningPhotoItem { studio.listeningPhoto = photo; studio.listeningPhotoIssue = nil }
                    } catch is CancellationError { }
                    catch { if selection == listeningPhotoItem { listeningPhotoMessage = error.localizedDescription } }
                }
                .toolbar {
                    ToolbarItem(placement: .primaryAction) { if studio.reviewing && !publishingExpanded { Button("녹음 편집") { studio.returnToRecording() } } }
                    ToolbarItem(placement: .cancellationAction) { Button("닫기") { if studio.recording || studio.processing || publishing { confirmClose = true } else { studio.shutdown(); dismiss() } } }
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("완료") { editingDescription = false } }
                }
                .confirmationDialog("녹음을 마치고 초안으로 저장할까요?", isPresented: $confirmClose, titleVisibility: .visible) {
                    Button("원본 보관 후 닫기") { publishTask?.cancel(); studio.shutdown(); dismiss() }
                } message: {
                    Text("원본과 초안은 보관됩니다. WAV 내보내기나 업로드 중이면 중단합니다. 이미 서버에 도착한 업로드는 초안에서 다시 열어 상태를 확인할 수 있어요.")
                }
                .sheet(isPresented: $showLyrics) { RecordingPositionPicker(studio: studio) }
                .sheet(isPresented: $showDuetEditor) { DuetPartEditor(studio: studio) }
                .task { ListeningAds.shared.studioOpen = true; await studio.prepare() }
                .onChange(of: scenePhase) { _, phase in if phase == .background { studio.shutdown() } else if phase == .active { studio.resume() } }
                .onDisappear { studio.shutdown(); ListeningAds.shared.studioOpen = false }
                .interactiveDismissDisabled(studio.recording || studio.processing || publishing)
                .confirmationDialog("이 녹음을 AIFECT에 공개할까요?", isPresented: $confirmPublish, titleVisibility: .visible) {
                    Button("합성 후 공개하기") { editingDescription = false; publishTask = Task { await publish() } }
                }
        }
    }
    private func progressLabel(_ value: Double) -> String { (studio.processing ? studio.processingTitle : "업로드") + " · " + String(Int(value * 100)) + "%" }
    private var microphoneControls: some View {
        DisclosureGroup("마이크 · 볼륨 · 모니터링", isExpanded: $microphoneExpanded) {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("마이크 입력 · \(Int(studio.microphoneGain * 100))%").font(.caption)
                                Slider(value: $studio.microphoneGain, in: 0...2, step: 0.01).tint(Brand.pink).accessibilityLabel("마이크 입력").disabled(studio.recording || studio.starting)
                                Toggle("모니터링", isOn: $studio.monitorEnabled).tint(Brand.pink)
                                Text("청음 음량 · \(Int(studio.monitorVolume * 100))%").font(.caption)
                                Slider(value: $studio.monitorVolume, in: 0...1).tint(Brand.pink).accessibilityLabel("청음 음량")
                                Text("내 목소리 · \(Int(studio.voiceVolume * 100))%").font(.caption)
                                Slider(value: $studio.voiceVolume, in: 0...1.5).tint(Brand.pink).accessibilityLabel("목소리 음량")
                                Text("반주 음량 · \(Int(studio.backingVolume * 100))%").font(.caption)
                                Slider(value: $studio.backingVolume, in: 0...1).tint(Brand.aqua).accessibilityLabel("녹음 중 반주 음량")
                                Text(studio.monitorMessage ?? "이어폰 연결 시 내 목소리를 들을 수 있어요. 연결 방식에 따라 지연이 생길 수 있습니다.").font(.caption).foregroundStyle(.secondary)
                            }.padding(.top, 12)
        }.padding(16).background(Brand.card, in: RoundedRectangle(cornerRadius: 18)).tint(Brand.pink)
    }
    @ViewBuilder private var recordingControls: some View {
        if studio.countdown > 0 {
            HStack { Text("\(studio.countdown)").font(.largeTitle.bold()).monospacedDigit(); Text("반주에 맞춰 준비하세요"); Spacer(); Button("시작 취소") { studio.cancelCountdown() } }
        } else if studio.recording {
            VStack(spacing: 10) {
                HStack {
                    Button(studio.paused ? "이어 부르기" : "일시정지") { studio.togglePause() }.buttonStyle(.bordered)
                    Button("녹음 멈추기") { studio.finish() }.buttonStyle(.borderedProminent).tint(Brand.pink)
                }
                if studio.paused { restartButton }
            }
        } else if studio.draft != nil {
            HStack {
                restartButton
                Button("녹음 확인·편집") { studio.reviewRecording() }.buttonStyle(.bordered).accessibilityIdentifier("review-recording")
            }
        } else {
            Button { focusLyrics += 1; Task { await studio.start() } } label: { Label(studio.elapsed > 0 ? "선택한 위치부터 녹음" : "녹음 시작", systemImage: "record.circle").font(.headline).padding(10).frame(maxWidth: .infinity) }
                .buttonStyle(.borderedProminent).tint(Brand.pink).foregroundStyle(.black)
                .disabled(!studio.ready || studio.guideIssue != nil).accessibilityIdentifier("start-recording")
        }
    }
    private var restartButton: some View {
        Button { focusLyrics += 1; Task { published = false; ownVoice = false; rights = false; duetConsent = false; afterWithdrawal = false; await studio.restartRecording() } } label: { Label("다시 시작", systemImage: "arrow.counterclockwise") }
            .buttonStyle(.borderedProminent).tint(Brand.pink).accessibilityIdentifier("restart-recording")
            .disabled(studio.guideIssue != nil)
    }
    private func publish() async {
        publishing = true; uploadProgress = nil; defer { publishing = false; uploadProgress = nil }
        guard !studio.scenePhotoBusy, !preparingListeningPhoto, studio.listeningPhotoIssue == nil else { return }
        do { try studio.preserveDraftSettings() } catch { studio.error = error.localizedDescription; return }
        await studio.mix(preview: false)
        guard !Task.isCancelled, let draft = studio.draft, let audio = studio.exportURL, studio.error == nil else { return }
        do {
            let id = try await CoverPublisher.submit(draft: draft, audio: audio, description: studio.listeningNote, ownVoice: ownVoice, rights: rights, duetConsent: duetConsent, afterWithdrawal: afterWithdrawal, progress: { value in uploadProgress = value })
            published = true; studio.shutdown(); model.player.pause()
            ListeningAds.shared.studioOpen = false
            await ListeningAds.shared.uploadCompleted(id: id)
            ListeningAds.shared.studioOpen = true
        } catch is CancellationError {} catch { studio.error = error.localizedDescription }
    }

}

struct DuetPartEditor: View {
    @ObservedObject var studio: RecordingStudio
    @Environment(\.dismiss) private var dismiss
    @State private var lines: [String] = []
    @State private var mode = "lyrics"
    @State private var issue = ""
    private var readOnly: Bool { studio.duetParentID != nil }
    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                DuetColorLegend()
                if !readOnly {
                    Picker("파트 지정 방식", selection: $mode) { Text("가사별 지정").tag("lyrics"); Text("자유롭게 부르기").tag("free") }.pickerStyle(.segmented)
                }
                Text(readOnly ? "먼저 정한 파트를 확인하고 내 차례를 불러주세요." : "각 가사 줄 오른쪽의 색을 선택해서 파트를 지정하세요.").font(.caption).foregroundStyle(AifectDesign.muted)
                ScrollView {
                    LazyVStack(spacing: 8) {
                        ForEach(studio.words.indices, id: \.self) { index in
                            let current = lines.indices.contains(index) ? lines[index] : ""
                            HStack(spacing: 4) {
                                Text(studio.words[index].1).font(.system(size: 16)).multilineTextAlignment(.center).frame(maxWidth: .infinity)
                                    .foregroundStyle(DuetPalette.color(part: current, ownPart: studio.ownPart))
                                if readOnly {
                                    Text(DuetGuide.title(part: current, ownPart: studio.ownPart)).font(.caption2).foregroundStyle(DuetPalette.color(part: current, ownPart: studio.ownPart))
                                } else {
                                    HStack(spacing: 0) {
                                        ForEach(["A", "both", "B"], id: \.self) { part in
                                            let color = DuetPalette.color(part: part, ownPart: "A")
                                            Button { mode = "lyrics"; if lines.indices.contains(index) { lines[index] = part }; issue = "" } label: {
                                                ZStack { Circle().stroke(color, lineWidth: 1.5).frame(width: 24, height: 24); if current == part { Circle().fill(color).frame(width: 17, height: 17) } }.frame(width: 40, height: 44)
                                            }.buttonStyle(.plain).accessibilityLabel("\(index + 1)번째 가사 \(DuetGuide.title(part: part, ownPart: "A"))").accessibilityAddTraits(current == part ? .isSelected : [])
                                        }
                                    }
                                }
                            }.padding(8).background(AifectDesign.raised, in: RoundedRectangle(cornerRadius: 12))
                                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12)))
                        }
                    }
                }
                if !issue.isEmpty { Text(issue).font(.caption).foregroundStyle(DuetPalette.mine) }
                HStack(spacing: 12) {
                    if !readOnly {
                        Button { lines = Array(repeating: "", count: studio.words.count); mode = studio.words.isEmpty ? "free" : "lyrics"; issue = "" } label: { Label("전체 초기화", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity, minHeight: 44) }.buttonStyle(.bordered)
                    }
                    Button(readOnly ? "닫기" : "적용하기") {
                        if !readOnly {
                            if mode == "lyrics", let error = DuetGuide.validation(lines: lines, count: studio.words.count) { issue = error; return }
                            studio.duetMode = mode; studio.duetLines = lines
                        }
                        dismiss()
                    }.frame(maxWidth: .infinity, minHeight: 44).buttonStyle(.borderedProminent).tint(DuetPalette.together).foregroundStyle(Color.black)
                }
            }.padding(16).background(Brand.background)
                .navigationTitle(readOnly ? "듀엣 파트 보기" : "듀엣 파트 나누기").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("닫기") { dismiss() } } }
        }.onAppear {
            lines = studio.words.indices.map { studio.duetLines.indices.contains($0) ? studio.duetLines[$0] : "" }
            mode = !readOnly && !studio.words.isEmpty && !lines.contains(where: { !$0.isEmpty }) ? "lyrics" : studio.duetMode
        }
    }
}
struct RecordingWaveform: View {
    let samples: [Float]
    var body: some View {
        GeometryReader { geo in
            Path { path in
                for (index, sample) in samples.enumerated() {
                    let x = geo.size.width * CGFloat(index) / CGFloat(max(1, samples.count - 1))
                    let height = max(2, CGFloat(sample) * geo.size.height * 0.45)
                    path.move(to: CGPoint(x: x, y: geo.size.height / 2 - height)); path.addLine(to: CGPoint(x: x, y: geo.size.height / 2 + height))
                }
            }.stroke(Brand.pink, style: StrokeStyle(lineWidth: 2, lineCap: .round))
        }.frame(height: 54).accessibilityLabel("녹음한 목소리 파형")
    }
}

struct RecordingPositionPicker: View {
    @ObservedObject var studio: RecordingStudio
    @Environment(\.dismiss) private var dismiss
    @State private var position = 0.0
    var body: some View {
        NavigationStack {
            List {
                Section("시작 위치") {
                    Slider(value: $position, in: 0...max(1, min(600, studio.song.duration > 0 ? studio.song.duration : 600) - 1))
                    Text(timeLabel(position)).monospacedDigit()
                    Button("이 위치부터 부르기") { select(position) }.disabled(studio.processing)
                    Text("새로 부른 구간만 교체하고 나머지 녹음은 유지합니다. 교체할 마지막 부분에서 녹음 마치기를 눌러주세요.").font(.caption).foregroundStyle(.secondary)
                }
                if studio.processing { ProgressView("현재 구간 저장 중…") }
                Section("가사를 눌러 시작 위치 선택") {
                    ForEach(studio.words.indices, id: \.self) { index in
                        Button { select(studio.words[index].0) } label: {
                            HStack(alignment: .top) { Text(timeLabel(studio.words[index].0)).font(.caption).monospacedDigit(); Text(studio.words[index].1) }
                        }.disabled(studio.processing)
                    }
                }
            }.navigationTitle("구간 선택").toolbar { Button("닫기") { dismiss() } }
                .onAppear { position = min(studio.previewPosition, studio.song.duration) }
        }
    }
    private func select(_ seconds: Double) { studio.selectRecordingPosition(seconds); dismiss() }
}

struct RecordingDraftsView: View {
    @EnvironmentObject private var model: AppModel
    @State private var drafts: [RecordingDraft] = []
    @State private var selection: RecordingDraft?
    @State private var deleting: RecordingDraft?
    @State private var error: String?
    var body: some View {
        ScrollView { LazyVStack(alignment: .leading, spacing: 14) {
            PageHeading(title: "초안", subtitle: "이 기기에 저장한 녹음이에요. 이어 편집하거나 삭제할 수 있어요.")
            ForEach(drafts) { draft in
                VStack(alignment: .leading, spacing: 12) {
                    HStack { CoverArt(song: draft.song, size: 48); VStack(alignment: .leading, spacing: 6) { Text(draft.song.title); Text("\(timeLabel(draft.length)) · \(draft.date.formatted(date: .abbreviated, time: .shortened))").font(.caption).foregroundStyle(.secondary) }; Spacer(); Image(systemName: "slider.horizontal.3") }
                    HStack(spacing: 12) {
                        Button { model.player.pause(); selection = draft } label: { Label("이어 편집", systemImage: "pencil") }.buttonStyle(ParityPill(color: Brand.pink))
                        Button { deleting = draft } label: { Label("삭제", systemImage: "trash").frame(minHeight: 44) }.font(.system(size: 13)).foregroundStyle(Brand.pink)
                    }
                }.padding(16).background(MusicSurface()).clipShape(RoundedRectangle(cornerRadius: 18))
            }
            if drafts.isEmpty { ContentUnavailableView("저장한 초안이 없어요", systemImage: "mic") }
            if let error { Text(error).foregroundStyle(Brand.pink) }
        }.padding(20) }.navigationTitle("내 녹음 초안").task(id: model.userID) { deleting = nil; selection = nil; reload() }
            .fullScreenCover(item: $selection, onDismiss: reload) { draft in StudioView(studio: RecordingStudio(song: draft.song, owner: draft.owner, draft: draft)) }
            .confirmationDialog("초안을 삭제할까요?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
                Button("초안 삭제", role: .destructive) {
                    guard let draft = deleting, let owner = model.userID else { return }
                    do { try draft.delete(currentOwner: owner); error = nil; reload() } catch { self.error = error.localizedDescription }
                    deleting = nil
                }
            } message: { Text("이 기기의 녹음은 복구할 수 없어요. 공개한 커버곡은 유지돼요.") }
    }
    private func reload() { drafts = model.userID.map { RecordingDraft.list(owner: $0) } ?? [] }
}

struct MobilePlayView: View {
    @EnvironmentObject private var model: AppModel
    @State private var mode: String
    @State private var section: String
    @State private var requestedSection: String?
    init(initialMode: String = "노래", initialSection: String = "추천") {
        _mode = State(initialValue: initialMode); _section = State(initialValue: initialSection)
    }
    @State private var kind = "all"
    @State private var query = ""
    @State private var rows: [[String: Any]] = []
    @State private var next: Int?
    @State private var error: String?
    @State private var busy = true
    @State private var retry = 0
    @State private var space: SiteWorkspace?
    @State private var completed: String?
    private var sections: [String] {
        switch mode {
        case "더빙": return ["작품찾기", "더빙참여", "내 작업"]
        case "둘러보기": return ["추천", "팔로잉", "인기", "최신"]
        default: return ["추천", "인기", "듀엣 참여", "내 초안"]
        }
    }
    private var path: String {
        if mode == "더빙" { return section == "더빙참여" ? "/api/play/participate" : "/api/dubbing/projects?tab=" + (section == "내 작업" ? "mine" : "open") }
        if mode == "둘러보기" {
            let tab = ["추천":"recommended","팔로잉":"following","인기":"popular","최신":"latest"][section] ?? "recommended"
            return "/api/play/works?tab=" + tab + "&type=" + kind
        }
        return ["듀엣 참여":"/api/duets","인기":"/api/play/songs?tab=recommended"][section] ?? "/api/karaoke"
    }
    private var gated: Bool { model.user == nil && ["내 초안","내 작업","팔로잉"].contains(section) }
    private var visible: [[String: Any]] {
        rows.filter { row in
            let song = Song(row)
            if section == "듀엣 참여" && (song.duetOpen != true || (model.userID != nil && model.userID == song.ownerID)) { return false }
            if section == "최신곡" && !song.isCover { return false }
            return query.isEmpty || ["title","name","artist","producer","ownerName","owner_name"].contains { row.string($0).localizedCaseInsensitiveContains(query) }
        }
    }
    var body: some View {
        VStack(spacing: 0) {
            CatalogTabs(names: ["노래","더빙","둘러보기"], selection: $mode)
            if mode != "더빙" { StudioSectionTabs(names: sections, selection: $section).padding(.horizontal, 12).padding(.vertical, 8) }
            if mode == "더빙" { DubbingDiscoveryView(initialSection: section) }
            else if gated { LoginPrompt(title: "로그인하고 내 작업을 이어가세요."); Spacer() }
            else if section == "내 초안" { RecordingDraftsView() }
            else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 16) {
                        if mode == "더빙" {
                            Button {
                                if model.user == nil { model.showLogin = true }
                                else { space = SiteWorkspace(area: "dubbing", key: "new", title: "더빙 만들기") }
                            } label: {
                                Label("더빙 만들기", systemImage: "plus")
                                    .font(.subheadline.bold()).foregroundStyle(Brand.background)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                                    .background(Brand.gradient, in: RoundedRectangle(cornerRadius: 12))
                            }.buttonStyle(.plain)
                        }
                        CatalogSearchField(prompt: mode == "노래" ? "곡 · 아티스트 · 제작자 검색" : "작품 · 창작자 검색", text: $query)
                        if mode == "둘러보기" {
                            Picker("작품 유형", selection: $kind) {
                                Text("전체").tag("all"); Text("솔로").tag("solo"); Text("듀엣").tag("duet"); Text("더빙").tag("dubbing")
                            }.pickerStyle(.menu)
                        }
                        if let error { RetryCard(message: error) { retry += 1 } }
                        let list = visible
                        LazyVGrid(columns: [GridItem(.flexible()),GridItem(.flexible())], alignment: .leading, spacing: 16) {
                            ForEach(list, id: \.selfID) { row in
                                card(row, queue: list.filter { !isDubbing($0) }.map(Song.init))
                            }
                        }
                        if busy { ProgressView() }
                        else if list.isEmpty && error == nil { Text(query.isEmpty ? "아직 표시할 작품이 없어요" : "검색 결과가 없어요") }
                        if let next { Button("더 보기") { Task { await fetch(offset: next) } }.disabled(busy) }
                    }.padding(.horizontal, 16).padding(.top, 4).padding(.bottom, 24)
                }.scrollDismissesKeyboard(.interactively)
            }
        }.onChange(of: mode) { _, _ in section = requestedSection ?? sections[0]; requestedSection = nil; query = "" }
            .onChange(of: section) { _, _ in query = "" }
            .task(id: "\(model.userID ?? "guest")|\(mode)|\(section)|\(kind)|\(retry)") {
                rows = []; next = nil; error = nil
                if mode != "더빙" && !gated && section != "내 초안" { await fetch(offset: 0) }
            }.onChange(of: model.homePlayRequest, initial: true) { _, value in
            if let value {
                if mode != "노래" { requestedSection = value; mode = "노래" }
                section = value; model.homePlayRequest = nil
            }
        }.navigationDestination(item: $space) { WorkspacePage(space: $0) }
            .sheet(isPresented: Binding(get: { completed != nil }, set: { if !$0 { completed = nil } })) { if let completed { CompletedDubbingView(id: completed) } }
    }
    private func isDubbing(_ row: [String: Any]) -> Bool {
        mode == "더빙" || row.string("type") == "dubbing" || row.string("kind") == "dubbing"
    }
    @ViewBuilder private func card(_ row: [String: Any], queue: [Song]) -> some View {
        let song = Song(row)
        if isDubbing(row) {
            let open = { if mode == "둘러보기" { completed = row.selfID } else { space = SiteWorkspace(area: "dubbing", key: row.string("id"), title: row.string("title")) } }
            VStack(alignment: .leading, spacing: 0) {
                Button(action: open) {
                    Color.clear.aspectRatio(1, contentMode: .fit).overlay { GeometryReader { bounds in DubbingCover(row: row).frame(width: bounds.size.width, height: bounds.size.height).clipped() } }.clipShape(RoundedRectangle(cornerRadius: 12)).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel(row.string("title") + " 작품 보기")
                    .overlay(alignment: .bottomTrailing) { ArtworkPlayButton(diameter: 34, label: row.string("title") + (row.string("state") == "complete" ? " 더빙 듣기" : " 작품 열기"), action: open).padding(5) }
                Button(action: open) {
                    HStack(spacing: 4) { Image(systemName: "waveform").font(.system(size: 15)).foregroundStyle(AifectDesign.muted); Text(row.string("title")).font(.system(size: 15, weight: .semibold)).lineLimit(1) }.frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
                }.buttonStyle(.plain)
                Text(row.string("ownerName", fallback: row.string("owner_name"))).font(.system(size: 13)).foregroundStyle(AifectDesign.muted).lineLimit(1)
                if mode == "더빙" {
                    let status = ["script_ready":"초안", "recruiting":"배역 모집 중", "recording":"녹음 중", "in_progress":"녹음 중", "mixing":"믹싱 중", "complete":"완료"][row.string("state")] ?? "제작 중"
                    Text(section == "작품찾기" ? "극본 · \(row.int("roleCount"))개 배역" : "\(status) · \(row.int("participants")) / \(row.int("roleCount"))명").font(.system(size: 12)).foregroundStyle(AifectDesign.muted).lineLimit(2).padding(.top, 3)
                    Button(section == "더빙참여" ? "배역 보기" : section == "내 작업" ? "작업 이어가기" : "극본 보기", action: open)
                        .frame(maxWidth: .infinity, minHeight: 44).font(.system(size: 13)).foregroundStyle(AifectDesign.secondaryText).overlay(RoundedRectangle(cornerRadius: 12).stroke(AifectDesign.stroke)).padding(.top, 10)
                } else {
                    Text(((row["genres"] as? [String])?.first ?? "") + " · " + timeLabel(row.number("duration"))).font(.system(size: 12)).foregroundStyle(AifectDesign.muted).padding(.top, 3)
                }
            }

        } else {
            CatalogSongTile(song: song, queue: queue, singTitle: mode == "노래" ? (section == "듀엣 참여" ? "듀엣 참여" : "노래하기") : nil)
        }
    }
    @MainActor private func fetch(offset: Int) async {
        let target = path, account = model.userID
        busy = true
        do {
            let endpoint = target + (target.contains("?") ? "&" : "?") + "offset=\(offset)"
            if offset == 0, let cached = API.shared.peek(endpoint) { rows = cached.objects(mode == "둘러보기" ? "works" : "tracks") }
            let data = try await API.shared.call(endpoint, fresh: true)
            try Task.checkCancellation()
            guard path == target, account == model.userID else { return }
            let incoming = data.objects(mode == "더빙" ? "projects" : mode == "둘러보기" ? "works" : "tracks")
            var seen = Set<String>()
            rows = ((offset == 0 ? [] : rows) + incoming).filter { !$0.selfID.isEmpty && seen.insert($0.selfID).inserted }
            next = data["nextOffset"] as? Int
            error = nil; busy = false
        } catch {
            guard !Task.isCancelled, path == target, account == model.userID else { return }
            if let failure = error as? APIError, [401, 403, 404].contains(failure.status) { rows = [] }
            self.error = error.localizedDescription; busy = false
        }
    }
}
