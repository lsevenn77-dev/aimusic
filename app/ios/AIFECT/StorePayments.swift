import StoreKit
import SwiftUI

@MainActor
final class StorePayments: ObservableObject {
    static let shared = StorePayments()
    static let premiumID = "kr.co.aifect.app.premium.monthly"
    static let goldIDs = [500, 1000, 5000, 10000].map { "kr.co.aifect.app.gold.\($0)" }
    @Published private(set) var products: [Product] = []
    @Published private(set) var busy = false
    @Published private(set) var loadingProducts = false
    @Published var message: String?
    @Published private(set) var balance = 0
    @Published private(set) var sandbox = false
    private let api: API
    private var updates: Task<Void, Never>?
    init(api: API? = nil, observeUpdates: Bool = true) {
        self.api = api ?? .shared
        guard observeUpdates else { return }
        updates = Task { [weak self] in
            for await result in StoreKit.Transaction.updates {
                guard let self else { return }
                do { try await self.deliver(result) }
                catch { self.message = error.localizedDescription }
            }
        }
    }
    deinit { updates?.cancel() }
    func load() async {
        guard !loadingProducts else { return }
        loadingProducts = true
        defer { loadingProducts = false }
        do {
            products = try await Product.products(for: [Self.premiumID] + Self.goldIDs).sorted { $0.price < $1.price }
            await refreshWallet()
            if products.isEmpty { message = "결제 상품을 불러오지 못했습니다. 잠시 후 다시 시도해주세요." }
        } catch { message = error.localizedDescription }
    }
    func refreshWallet() async {
        if let value = try? await api.call("/api/gold") { balance = (value["balance"] as? NSNumber)?.intValue ?? 0 }
        else { balance = 0 }
    }
    func resetAccount() { balance = 0; message = nil; sandbox = false }
    func purchase(_ product: Product) async {
        guard !busy else { return }
        busy = true; message = nil; defer { busy = false }
        do {
            let account = try await api.call("/api/apple/account", method: "POST", body: [:])
            guard let token = UUID(uuidString: account.string("app_account_token")) else { throw PaymentError.account }
            switch try await product.purchase(options: [.appAccountToken(token)]) {
            case .success(let result): try await deliver(result)
            case .pending: message = "구매 승인을 기다리고 있습니다. 승인되면 자동으로 반영됩니다."
            case .userCancelled: break
            @unknown default: message = "구매 상태를 확인할 수 없습니다. 구매 복원을 이용해주세요."
            }
        } catch { message = error.localizedDescription }
    }
    func restore() async {
        guard !busy else { return }
        busy = true; message = nil; defer { busy = false }
        do {
            try await AppStore.sync()
            var found = false
            for await result in StoreKit.Transaction.currentEntitlements { try await deliver(result); found = true }
            for await result in StoreKit.Transaction.unfinished { try await deliver(result); found = true }
            await refreshWallet()
            if !found { message = "복원할 구독이 없습니다. 사용한 골드와 지급 완료된 골드는 AIFECT 계정에 저장됩니다." }
        } catch { message = error.localizedDescription }
    }
    func retryUnfinished() async {
        for await result in StoreKit.Transaction.unfinished {
            do { try await deliver(result) } catch { message = error.localizedDescription }
        }
    }
    private func deliver(_ result: VerificationResult<StoreKit.Transaction>) async throws {
        guard case .verified(let transaction) = result else { throw PaymentError.unverified }
        guard ([Self.premiumID] + Self.goldIDs).contains(transaction.productID) else { return }
        // The server validates Apple's signature and account binding before fulfillment.
        // Leave the StoreKit transaction unfinished if the network/server rejects it.
        let response = try await api.call("/api/apple/transactions", method: "POST", body: ["signed_transaction": result.jwsRepresentation])
        guard response["ok"] as? Bool == true else { throw PaymentError.delivery }
        sandbox = response["sandbox"] as? Bool ?? false
        await transaction.finish()
        await refreshWallet()
        message = sandbox ? "테스트 구매가 검증되었습니다. 실제 골드·정산에는 반영되지 않습니다." : "구매가 계정에 반영되었습니다."
    }
}

private enum PaymentError: LocalizedError {
    case account, unverified, delivery
    var errorDescription: String? {
        switch self {
        case .account: return "결제 계정을 확인하지 못했습니다. 다시 로그인해주세요."
        case .unverified: return "Apple 구매 내역을 검증하지 못했습니다."
        case .delivery: return "구매 반영을 확인하지 못했습니다. 구매 복원을 눌러 다시 확인해주세요."
        }
    }
}

struct PaymentStoreView: View {
    @EnvironmentObject var model: AppModel
    @ObservedObject private var store = StorePayments.shared
    @State private var manage = false
    @State private var summary: [String: Any] = [:]
    @State private var summaryFailed = false
    @State private var refresh = 0
    var body: some View {
        List {
            Section("내 계정") {
                Text(model.user?.string("name") ?? "로그인이 필요합니다")
                LabeledContent("보유 골드", value: "\(store.balance)개")
            }
            Section("AIFECT Premium") {
                if !summary.isEmpty {
                    LabeledContent("내 이용권", value: summary.string("plan") == "premium" ? "Premium" : "무료")
                    if summary.objects("passes").contains(where: { $0.string("source") == "event" }) {
                        Text("연말 무료 이벤트로 12월 31일까지 Premium을 이용합니다. 이 이벤트는 유료 구독으로 자동 전환되지 않습니다.")
                    }
                }
                if summaryFailed { Button("내 이용권 다시 확인") { refresh += 1 } }
                if model.userID == nil { Button("로그인하고 내 이용권 확인") { _ = model.requireLogin() } }
                Text("무료 회원은 제작곡을 월 3곡, Premium 회원은 월 10곡 등록할 수 있습니다. 등록된 전체 가사, 무제한 플레이리스트와 커버 업로드는 공통 혜택입니다.")
                Text("Premium은 광고 없이 지원 곡을 최대 AAC 256kbps로 감상할 수 있습니다. 웹 녹음 편집에서 음색 보정·구간 재녹음·구간 크롭을 제공합니다. 프로필에서는 골드 닉네임·Premium 배지·문라이트 골드 테두리를 이용할 수 있습니다.")
                if summary.flag("can_start_subscription"), let product = store.products.first(where: { $0.id == StorePayments.premiumID }) {
                    purchaseButton(product, title: "Premium 월간 구독", suffix: " / 월")
                }
                Text("구매 가능 여부와 최종 가격은 App Store 구매 화면에서 확인해 주세요. 유료 구독을 시작하면 매월 자동 갱신되며 Apple 계정의 구독 관리에서 해지할 수 있습니다.").font(.caption).foregroundStyle(.secondary)
            }
            Section("골드 충전") {
                ForEach(store.products.filter { StorePayments.goldIDs.contains($0.id) }) { product in
                    purchaseButton(product, title: product.displayName, suffix: "")
                }
                Text("골드는 음악에 선물을 보낼 때 사용합니다. 구독과 별도로 구매하며 AIFECT 계정에 귀속됩니다.").font(.caption).foregroundStyle(.secondary)
            }
            if store.loadingProducts { ProgressView("Apple 결제 상품을 불러오는 중").accessibilityIdentifier("store-products-loading") }
            if store.products.isEmpty { Button("상품 다시 불러오기") { Task { await store.load() } }.disabled(store.loadingProducts) }
            if let message = store.message { Section { Text(message).font(.subheadline) } }
            Section {
                Button("구매 복원") { Task { await store.restore(); model.walletRevision += 1; try? await model.loadMe() } }.disabled(store.busy || model.user == nil)
                Button("Apple 구독 관리") { manage = true }
                Link("Apple 구매 내역·환불 요청", destination: URL(string: "https://reportaproblem.apple.com/")!)
                Link("AIFECT 결제·환불 문의", destination: Endpoint.origin.appendingPathComponent("contact"))
                Link("이용약관", destination: Endpoint.origin.appendingPathComponent("terms"))
                Link("개인정보 처리방침", destination: Endpoint.origin.appendingPathComponent("privacy"))
            }
        }.accessibilityIdentifier("payment-list").navigationTitle("Premium · 골드")
            .manageSubscriptionsSheet(isPresented: $manage)
            .task(id: "\(model.userID ?? "")-\(refresh)-\(model.walletRevision)") { await loadSummary() }
            .task { await store.load(); if model.user != nil { await store.retryUnfinished(); try? await model.loadMe() } }
            .overlay { if store.busy { ProgressView("Apple 구매 확인 중").padding(22).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18)) } }
    }
    private func loadSummary() async {
        summary = [:]; summaryFailed = false
        guard let owner = model.userID else { return }
        do {
            while !Task.isCancelled {
                let data = try await API.shared.call("/api/account/summary", fresh: true)
                guard !Task.isCancelled, model.userID == owner else { return }
                guard data.object("account").string("id") == owner else { summaryFailed = true; return }
                summary = data
                let now = Date().timeIntervalSince1970
                guard let next = data.objects("passes").map({ $0.number("until") }).filter({ $0 > now }).min() else { return }
                try await Task.sleep(for: .seconds(next - now))
                summary = [:]
            }
        } catch { if !Task.isCancelled, model.userID == owner { summaryFailed = true } }
    }
    private func purchaseButton(_ product: Product, title: String, suffix: String) -> some View {
        Button {
            guard model.requireLogin() else { return }
            Task { await store.purchase(product); model.walletRevision += 1; try? await model.loadMe() }
        } label: {
            HStack { Text(title); Spacer(); Text(product.displayPrice + suffix).bold() }
        }.disabled(store.busy)
    }
}
