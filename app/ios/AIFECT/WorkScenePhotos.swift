import SwiftUI
import PhotosUI
import CoreTransferable
import UniformTypeIdentifiers
import ImageIO
import CryptoKit

struct WorkScenePhoto: Codable, Hashable, Identifiable {
    let id: String
    var name: String
    var url: String?
    var localWebP: Data?
    var stagedAt: Date?

    var payload: [String: String] { ["id": id, "name": name] }
    fileprivate var sourceKey: String { localWebP != nil ? id : (url ?? id) }

    static func read(_ work: [String: Any]) -> [Self] {
        work.objects("scene_photos").prefix(10).compactMap { row in
            guard let id = row["id"] as? String, let name = row["name"] as? String else { return nil }
            return Self(id: id, name: name, url: row["url"] as? String)
        }
    }

    @MainActor static func stage(_ data: Data, api: API? = nil) async throws -> String {
        let bytes = try await (api ?? .shared).request("/api/listening/photos", method: "PUT", bytes: data, type: "image/webp")
        let result = try JSONDecoder().decode([String: String].self, from: bytes)
        guard let id = result["id"], id.utf8.count == 64,
              id.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
            throw APIError(status: 0, message: "장면 사진 등록 결과를 확인할 수 없습니다.")
        }
        return id
    }

    // A long-lived draft retains its WebP bytes after the server's temporary copy expires.
    @MainActor static func prepareForSave(_ photos: [Self], api: API? = nil) async throws -> [[String: String]] {
        var sent = Set<String>()
        for photo in photos {
            if let data = photo.localWebP, sent.insert(photo.id).inserted,
               photo.stagedAt.map({ !(0..<86_400).contains(Date().timeIntervalSince($0)) }) ?? true {
                guard try await stage(data, api: api) == photo.id else {
                    throw APIError(status: 0, message: "\(photo.name) 사진을 다시 등록해 주세요.")
                }
            }
        }
        return photos.map(\.payload)
    }

    @MainActor fileprivate func image(maxPixels: Int) async throws -> UIImage {
        if let data = localWebP {
            if let decoded = await Task.detached(priority: .userInitiated, operation: {
                ArtworkRepository.decode(data, maxPixelSize: maxPixels)
            }).value { return decoded }
        } else if let url {
            return try await ArtworkRepository.shared.image(at: Endpoint.url(url), maxPixelSize: maxPixels)
        }
        throw APIError(status: 0, message: "사진을 열 수 없습니다.")
    }
}

struct WorkSceneTiming {
    enum Effect: Int { case fade, left, zoomOut, right, wipe, up, zoomIn }
    static let intervals = [5100, 4400, 5800, 4700, 5400, 4200, 5600]
    let step: Int
    let effect: Effect
    let elapsed: Int
    let untilNext: Int

    init(seconds: Double) {
        let milliseconds = seconds.isFinite && seconds > 0 && seconds < Double(Int.max / 1000)
            ? Int((seconds * 1000).rounded(.toNearestOrAwayFromZero)) : 0
        let cycles = milliseconds / 35_200
        var offset = milliseconds % 35_200
        var index = 0
        while offset >= Self.intervals[index] {
            offset -= Self.intervals[index]
            index += 1
        }
        step = cycles * 7 + index
        effect = Effect(rawValue: (step + 2 * cycles) % 7) ?? .fade
        elapsed = offset
        untilNext = Self.intervals[index] - offset
    }

    var progress: CGFloat {
        guard step > 0, elapsed < 900 else { return 1 }
        let t = CGFloat(elapsed) / 900
        return t * t * (3 - 2 * t)
    }
}

struct WorkSceneArtwork: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @EnvironmentObject private var model: AppModel
    var photos: [WorkScenePhoto]
    var previewID: String? = nil
    var position: Double
    var playing: Bool
    var readPosition: (() -> Double)? = nil
    var cover: UIImage?
    @State private var images: [String: UIImage] = [:]
    @State private var failed = Set<String>()

    var body: some View {
        let active = scenePhase == .active
        let quiet = reduceMotion || ProcessInfo.processInfo.isLowPowerModeEnabled
        let manual = previewID
        let timing = WorkSceneTiming(seconds: position)
        let drawing = active && playing && manual == nil && readPosition != nil && !quiet && photos.count > 1
            && (timing.progress < 1 || timing.untilNext <= 650)
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !drawing)) { _ in
            let seconds = active ? (readPosition?() ?? position) : position
            frame(at: WorkSceneTiming(seconds: seconds), manual: manual, quiet: quiet, visible: active)
        }
        .onChange(of: model.userID) { _, _ in images.removeAll(); failed.removeAll() }
        .onChange(of: photos.map(\.sourceKey)) { _, _ in failed.removeAll() }
        .allowsHitTesting(false).accessibilityHidden(true)
    }

    private func frame(at timing: WorkSceneTiming, manual: String?, quiet: Bool, visible: Bool) -> some View {
        let available = photos.filter { !failed.contains($0.sourceKey) }
        let count = available.count
        let pinned = manual.flatMap { id in available.firstIndex { $0.id == id } }
        let index = pinned ?? (timing.step % max(count, 1))
        let current = count > 0 ? available[index] : nil
        let next = count > 1 ? available[(index + 1) % count] : nil
        let p = quiet || pinned != nil || count < 2 ? 1 : timing.progress
        let previous = p < 1 ? available[(index + count - 1) % count] : nil
        let wanted = [current, previous, next].compactMap { $0 }
        let keys = wanted.map(\.sourceKey)
        let ready = current.flatMap { images[$0.sourceKey] }
        let old = previous.flatMap { images[$0.sourceKey] }
        let canTransition = p < 1 && ready != nil && old != nil
        return GeometryReader { proxy in
            let size = proxy.size
            ZStack {
                if canTransition, let old {
                    photoLayer(old, size)
                        .scaleEffect(timing.effect == .zoomOut ? 1 + 0.12 * p : 1)
                }
                if let image = ready ?? old ?? cover {
                    let t: CGFloat = canTransition ? p : 1
                    let effect = timing.effect
                    photoLayer(image, size)
                        .scaleEffect(effect == .zoomIn ? 1 + 0.13 * (1-t) : effect == .zoomOut ? 1 + 0.04 * (1-t) : 1)
                        .offset(x: effect == .left ? size.width * (1-t) : effect == .right ? -size.width * (1-t) : 0,
                                y: effect == .up ? size.height * (1-t) : 0)
                        .opacity([.fade, .zoomIn, .zoomOut].contains(effect) ? Double(t) : 1)
                        .mask(alignment: .leading) { Rectangle().frame(width: size.width * (effect == .wipe ? t : 1)) }
                } else { Brand.card }
            }.frame(width: size.width, height: size.height).clipped()
        }
        .task(id: [visible ? "active" : "hidden", model.userID ?? "guest"] + keys) {
            guard visible else { return }
            images = images.filter { keys.contains($0.key) }
            for photo in wanted where images[photo.sourceKey] == nil {
                do {
                    let image = try await photo.image(maxPixels: 1500)
                    try Task.checkCancellation()
                    images[photo.sourceKey] = image
                } catch {
                    guard !Task.isCancelled else { return }
                    failed.insert(photo.sourceKey)
                    return
                }
            }
        }
    }

    private func photoLayer(_ photo: UIImage, _ size: CGSize) -> some View {
        ZStack {
            Image(uiImage: photo).resizable().scaledToFill()
                .frame(width: size.width * 1.16, height: size.height * 1.16).clipped()
                .blur(radius: 16).brightness(-0.15)
            Image(uiImage: photo).resizable().scaledToFit().frame(width: size.width, height: size.height)
        }.frame(width: size.width, height: size.height).clipped()
    }
}

private struct PickedSceneFile: Transferable {
    let name: String
    let webP: Data
    let digest: String
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .image) { received in
            let file = received.file
            let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize
            guard let size, size > 0, size <= 10 * 1024 * 1024 else {
                throw APIError(status: 0, message: "10MB 이하의 사진을 선택해 주세요.")
            }
            let bytes = try Data(contentsOf: file, options: .mappedIfSafe)
            guard bytes.count <= 10 * 1024 * 1024,
                  let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                  let type = CGImageSourceGetType(source) as String?,
                  [UTType.jpeg.identifier, UTType.png.identifier, UTType.webP.identifier].contains(type),
                  CGImageSourceGetCount(source) == 1 else {
                throw APIError(status: 0, message: "JPG·PNG·WebP 정지 사진을 선택해 주세요.")
            }
            let webP = try ChatImageEncoder.encode(bytes, maxPixelSize: 1500)
            let name = String(file.lastPathComponent.prefix(180))
            return PickedSceneFile(name: name, webP: webP,
                                   digest: SHA256.hash(data: webP).map { String(format: "%02x", $0) }.joined())
        }
    }
}

private struct ScenePhotoAttempt: Identifiable {
    let id = UUID()
    let item: PhotosPickerItem
    let replacing: Int?
    let oldID: String?
    var file: PickedSceneFile?
    var error = ""
}

private struct ScenePhotoJob: Identifiable {
    let id = UUID()
    let attempts: [ScenePhotoAttempt]
}

struct WorkScenePhotoEditor: View {
    @Binding var photos: [WorkScenePhoto]
    @Binding var previewID: String?
    var busyChanged: (Bool) -> Void = { _ in }
    @State private var adding: [PhotosPickerItem] = []
    @State private var replacement: PhotosPickerItem?
    @State private var replaceIndex: Int?
    @State private var showReplace = false
    @State private var job: ScenePhotoJob?
    @State private var failures: [ScenePhotoAttempt] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
            HStack {
                Text("장면 사진").font(.subheadline.weight(.semibold))
                Text("\(photos.count)/10").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                Spacer()
                PhotosPicker(selection: $adding, maxSelectionCount: max(1, 10 - photos.count),
                             selectionBehavior: .ordered, matching: .images, preferredItemEncoding: .current) {
                    Label("사진 추가", systemImage: "plus")
                }.font(.caption).buttonStyle(CatalogButtonStyle()).disabled(photos.count >= 10 || job != nil)
            }
            if !photos.isEmpty {
                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(Array(photos.indices), id: \.self) { index in row(photos[index], index) }
                    }
                }.frame(height: min(202, CGFloat(photos.count) * 46))
            }
            Text("JPG · PNG · WebP · 사진당 최대 10MB").font(.caption2).foregroundStyle(.secondary)
            if job != nil { ProgressView("장면 사진 등록 중").font(.caption) }
            ForEach(failures) { failure in
                HStack {
                    Text((failure.file?.name).map { $0 + " · " + failure.error } ?? failure.error)
                        .font(.caption).foregroundStyle(Brand.pink)
                    Spacer()
                    Button("다시 등록") { enqueue([failure]) }.font(.caption).disabled(job != nil)
                    Button { failures.removeAll { $0.id == failure.id } } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("오류 닫기").frame(minWidth: 36, minHeight: 40)
                }
            }
        }
        .photosPicker(isPresented: $showReplace, selection: $replacement, matching: .images, preferredItemEncoding: .current)
        .onChange(of: adding) { _, picks in
            guard !picks.isEmpty else { return }
            adding = []
            enqueue(picks.map { ScenePhotoAttempt(item: $0, replacing: nil, oldID: nil) })
        }
        .onChange(of: replacement) { _, pick in
            guard let pick, let index = replaceIndex, photos.indices.contains(index) else { return }
            replacement = nil
            enqueue([ScenePhotoAttempt(item: pick, replacing: index, oldID: photos[index].id)])
        }
        .task(id: job?.id) {
            guard let job else { return }
            for attempt in job.attempts {
                guard !Task.isCancelled else { return }
                await register(attempt)
            }
            guard !Task.isCancelled, self.job?.id == job.id else { return }
            self.job = nil
            busyChanged(false)
        }
        .onDisappear { job = nil; busyChanged(false) }
    }

    @ViewBuilder private func row(_ photo: WorkScenePhoto, _ index: Int) -> some View {
        HStack(spacing: 2) {
            Button { previewID = photo.id } label: {
                HStack(spacing: 6) {
                    WorkSceneThumbnail(photo: photo)
                    Text("\(index + 1). \(photo.name)").lineLimit(1)
                }.font(.caption).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityAddTraits(previewID == photo.id ? [.isSelected] : [])
            rowAction("위로 이동", "chevron.up", disabled: index == 0) { photos.swapAt(index, index - 1) }
            rowAction("아래로 이동", "chevron.down", disabled: index + 1 == photos.count) { photos.swapAt(index, index + 1) }
            rowAction("사진 교체", "arrow.triangle.2.circlepath", disabled: false) {
                replaceIndex = index; showReplace = true
            }
            rowAction("사진 삭제", "trash", disabled: false) {
                photos.remove(at: index)
                if previewID == photo.id { previewID = photos.isEmpty ? nil : photos[min(index, photos.count - 1)].id }
            }
        }.padding(.horizontal, 4)
            .background(previewID == photo.id ? Brand.aqua.opacity(0.10) : Brand.card, in: RoundedRectangle(cornerRadius: 7))
            .disabled(job != nil)
    }

    private func rowAction(_ text: String, _ symbol: String, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: symbol).font(.caption).frame(width: 34, height: 44) }
            .buttonStyle(.plain).disabled(disabled).opacity(disabled ? 0.35 : 1).accessibilityLabel(text)
    }

    private func enqueue(_ attempts: [ScenePhotoAttempt]) {
        guard job == nil, !attempts.isEmpty else { return }
        job = ScenePhotoJob(attempts: attempts)
        busyChanged(true)
    }

    @MainActor private func register(_ original: ScenePhotoAttempt) async {
        var attempt = original
        failures.removeAll { $0.id == attempt.id }
        do {
            if attempt.file == nil { attempt.file = try await attempt.item.loadTransferable(type: PickedSceneFile.self) }
            try Task.checkCancellation()
            guard let file = attempt.file else { throw APIError(status: 0, message: "선택한 사진을 열 수 없습니다.") }
            let index: Int?
            if let prior = attempt.replacing, let oldID = attempt.oldID {
                if photos.indices.contains(prior), photos[prior].id == oldID { index = prior }
                else if let moved = photos.firstIndex(where: { $0.id == oldID }) { index = moved }
                else { return }
            } else {
                guard photos.count < 10 else { throw APIError(status: 0, message: "장면 사진은 최대 10장까지 등록할 수 있습니다.") }
                index = nil
            }
            let existing = photos.first { $0.id == file.digest }
            let saved: WorkScenePhoto
            if let existing {
                saved = WorkScenePhoto(id: existing.id, name: file.name, url: existing.url,
                                       localWebP: existing.localWebP, stagedAt: existing.stagedAt)
            } else {
                let id = try await WorkScenePhoto.stage(file.webP)
                try Task.checkCancellation()
                guard id == file.digest else { throw APIError(status: 0, message: "등록한 사진을 확인할 수 없습니다.") }
                saved = WorkScenePhoto(id: id, name: file.name, localWebP: file.webP, stagedAt: Date())
            }
            if let index {
                guard photos.indices.contains(index), photos[index].id == attempt.oldID else { return }
                photos[index] = saved
            } else if existing == nil && photos.count < 10 { photos.append(saved) }
            previewID = saved.id
        } catch {
            guard !Task.isCancelled else { return }
            attempt.error = error.localizedDescription
            failures.append(attempt)
        }
    }
}

private struct WorkSceneThumbnail: View {
    var photo: WorkScenePhoto
    @State private var image: UIImage?
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFill() }
            else { Image(systemName: "photo").foregroundStyle(.secondary) }
        }.frame(width: 34, height: 34).clipShape(RoundedRectangle(cornerRadius: 4)).accessibilityHidden(true)
            .task(id: photo.sourceKey) {
                image = nil
                let next = try? await photo.image(maxPixels: 100)
                if !Task.isCancelled { image = next }
            }
    }
}
