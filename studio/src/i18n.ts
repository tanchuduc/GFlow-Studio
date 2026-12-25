export type Lang = "en" | "vi";

const STORAGE_KEY = "gflow_studio_lang";

let currentLang: Lang = (() => {
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved === "vi" || saved === "en") return saved;
  } catch {
    // Ignore storage access errors in restricted webviews
  }
  return "en";
})();

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    // Brand & Common
    "app.name": "GFlow Studio",
    "common.refresh": "Refresh",
    "common.save": "Save",
    "common.saving": "Saving...",
    "common.cancel": "Cancel",
    "common.close": "Close",
    "common.loading": "Loading...",
    "common.copy": "Copy",
    "common.copied": "Copied!",
    "common.delete": "Delete",
    "common.remove": "Remove",
    "common.confirm": "Confirm",
    "common.apply": "Apply",
    "common.reset": "Reset",
    "common.dismiss": "Dismiss",
    "common.export": "Export",
    "common.import": "Import",
    "common.search": "Search...",
    "common.noData": "No data available",
    "common.error": "Error",
    "common.success": "Success",
    "common.enabled": "Enabled",
    "common.disabled": "Disabled",
    "common.enable": "Enable",
    "common.disable": "Disable",
    "common.show": "Show",
    "common.hide": "Hide",
    "common.credits": "credits",
    "common.credit": "credit",
    "common.min": "min",
    "common.hours": "h",
    "common.days": "days",
    "common.perDay": "/ day",
    "common.unknown": "Unknown",

    // Navigation Tabs
    "nav.overview": "Overview",
    "nav.requests": "Requests",
    "nav.accounts": "Accounts & Credits",
    "nav.generations": "Generations",
    "nav.generate": "Quick Generate",
    "nav.film": "Film",
    "nav.usage": "Usage",
    "nav.pricing": "Pricing",
    "nav.settings": "Settings",

    // Update Banner
    "banner.updateAvailable": "Update available: v{version}",
    "banner.updateNow": "Update now",
    "banner.updating": "Updating...",
    "banner.viewRelease": "Release notes",
    "banner.updated": "Updated to v{version}. Reload to use the new version.",
    "banner.staleData": "Showing cached snapshot. Click Refresh for live credits.",

    // Global Filters & Time Presets
    "filter.allTime": "All time",
    "filter.today": "Today",
    "filter.yesterday": "Yesterday",
    "filter.7d": "Last 7 days",
    "filter.30d": "Last 30 days",
    "filter.thisWeek": "This week",
    "filter.lastWeek": "Last week",
    "filter.thisMonth": "This month",
    "filter.lastMonth": "Last month",
    "filter.custom": "Custom range",
    "filter.from": "From",
    "filter.to": "To",
    "filter.allAccounts": "All accounts",
    "filter.allSources": "All sources",
    "filter.allModels": "All models",
    "filter.allStatuses": "All statuses",
    "filter.allKinds": "All media",
    "filter.videos": "Videos",
    "filter.images": "Images",

    // Overview & Analytics
    "overview.title": "Studio Overview",
    "overview.kpi.poolCredits": "Total Pool Credits",
    "overview.kpi.spentTracked": "Credits Spent",
    "overview.kpi.remaining": "Remaining Credits",
    "overview.kpi.activeAccount": "Active Account",
    "overview.kpi.requests": "Total Requests",
    "overview.kpi.generations": "Generations",
    "overview.kpi.burnRate": "Burn Rate",
    "overview.kpi.estDaysLeft": "Est. Days Left",
    "overview.kpi.successRate": "Success Rate",
    "overview.kpi.avgCost": "Avg. Cost / Req",
    "overview.sparkline.dailySpend": "Daily Credit Spend",
    "overview.heatmap.title": "Activity Heatmap",
    "overview.heatmap.less": "Less",
    "overview.heatmap.more": "More",
    "overview.heatmap.peakDay": "Peak day",
    "overview.chart.modelDist": "Model Distribution",
    "overview.chart.costDist": "Cost Distribution",
    "overview.table.modelStats": "Model Statistics",
    "overview.table.model": "Model",
    "overview.table.requests": "Requests",
    "overview.table.credits": "Credits",
    "overview.table.share": "Share",
    "overview.table.avgReq": "Avg / Req",
    "overview.insights.title": "Optimization Insights",
    "overview.insights.lowCredit": "Active account is below {threshold} credits. Consider switching accounts.",
    "overview.insights.liteSavings": "Using Veo 3.1 Lite for drafts can reduce credit spend by up to 60%.",
    "overview.insights.healthy": "Credit pool is healthy across {count} active profiles.",

    // Accounts & Credits
    "accounts.title": "Accounts & Credits",
    "accounts.active": "Active Account",
    "accounts.pool": "Credit Pool",
    "accounts.total": "Total",
    "accounts.spent": "Spent",
    "accounts.remaining": "Remaining",
    "accounts.burnRate": "Burn rate",
    "accounts.estDaysLeft": "Est. days left",
    "accounts.searchPlaceholder": "Search accounts by name or email...",
    "accounts.filter.all": "All",
    "accounts.filter.active": "Active",
    "accounts.filter.hasCredits": "Has credits",
    "accounts.filter.lowCredits": "Low credits",
    "accounts.action.switch": "Switch",
    "accounts.action.verify": "Verify",
    "accounts.action.remove": "Remove",
    "accounts.action.add": "Add account",
    "accounts.action.refreshAll": "Refresh credits",
    "accounts.badge.active": "Active",
    "accounts.badge.verified": "Session OK",
    "accounts.badge.expired": "Expired",
    "accounts.badge.low": "Low",
    "accounts.col.account": "Account",
    "accounts.col.credits": "Credits",
    "accounts.col.session": "Session",
    "accounts.col.lastUsed": "Last Used",
    "accounts.col.actions": "Actions",
    "accounts.modal.addTitle": "Add Google Flow Account",
    "accounts.modal.profileName": "Profile name",
    "accounts.modal.emailHint": "Optional label or Google email",
    "accounts.empty": "No accounts match the current filter.",

    // Requests Log
    "requests.title": "Requests Log",
    "requests.searchPlaceholder": "Search by prompt, model, profile, or note...",
    "requests.col.time": "Time",
    "requests.col.profile": "Account",
    "requests.col.action": "Action",
    "requests.col.model": "Model",
    "requests.col.before": "Before",
    "requests.col.after": "After",
    "requests.col.used": "Used",
    "requests.col.status": "Status",
    "requests.col.note": "Note",
    "requests.status.success": "Success",
    "requests.status.failed": "Failed",
    "requests.status.pending": "Pending",
    "requests.status.running": "Running",
    "requests.empty": "No requests recorded in this range.",

    // Generations & Quick Generate
    "generations.title": "Local Generations",
    "generations.searchPlaceholder": "Search generations by prompt or ID...",
    "generations.empty": "No local generations found.",
    "generate.title": "Quick Generate",
    "generate.prompt": "Prompt",
    "generate.promptPlaceholder": "Describe the shot, camera motion, lighting, and subject...",
    "generate.model": "Model",
    "generate.aspect": "Aspect ratio",
    "generate.duration": "Duration",
    "generate.profile": "Account profile",
    "generate.submit": "Send to Agent",

    // Pricing & Cost Estimator
    "pricing.title": "Pricing & Cost Estimator",
    "pricing.subtitle": "Compare Google Flow credit rates across plans and estimate batch costs.",
    "pricing.tier.ultra": "AI Ultra",
    "pricing.tier.pro": "AI Pro",
    "pricing.tier.free": "Free / Trial",
    "pricing.model.veoLite": "Veo 3.1 Lite",
    "pricing.model.veoFast": "Veo 3.1 Fast",
    "pricing.model.veoQuality": "Veo 3.1 Quality",
    "pricing.model.omni": "Flow Omni",
    "pricing.model.nanoBanana": "Nano Banana (Image)",
    "pricing.model.upscale": "Video Upscale",
    "pricing.model.extend": "Video Extend",
    "pricing.estimator.title": "Cost Estimator",
    "pricing.estimator.model": "Model",
    "pricing.estimator.tier": "Plan tier",
    "pricing.estimator.clips": "Number of clips / images",
    "pricing.estimator.duration": "Clip duration",
    "pricing.estimator.totalCost": "Estimated Total Cost",
    "pricing.estimator.perUnit": "Cost per item",
    "pricing.estimator.remainingAfter": "Pool remaining after",
    "pricing.estimator.sufficient": "Sufficient credits",
    "pricing.estimator.insufficient": "Insufficient credits",

    // Usage Tab
    "usage.title": "Credit Usage & Reconciliation",
    "usage.granularity.day": "Day",
    "usage.granularity.week": "Week",
    "usage.granularity.month": "Month",
    "usage.source.google": "Google One Activity",
    "usage.source.tracker": "Local Tracker",
    "usage.reconcile.title": "Balance Reconciliation",
    "usage.reconcile.allowance": "Monthly allowance",
    "usage.reconcile.balance": "Current balance",
    "usage.reconcile.cutoff": "Billing cutoff",
    "usage.reconcile.extra": "Extra credits",
    "usage.reconcile.expected": "Expected",
    "usage.reconcile.actual": "Actual",
    "usage.reconcile.diff": "Difference",
    "usage.tracker.title": "Background Tracker",
    "usage.tracker.running": "Running",
    "usage.tracker.stopped": "Stopped",
    "usage.tracker.lastSync": "Last sync",
    "usage.tracker.start": "Start tracker",
    "usage.tracker.stop": "Stop tracker",
    "usage.tracker.syncNow": "Sync now",
    "usage.import.title": "Import Google One Activity CSV",
    "usage.import.accountLabel": "Account label",
    "usage.import.csvLabel": "Paste CSV or choose file",
    "usage.import.copyScript": "Copy exporter script",
    "usage.import.showScript": "Show script text",
    "usage.import.hideScript": "Hide script text",
    "usage.import.btn": "Import CSV",
    "usage.import.clear": "Clear data",

    // Settings Tab
    "settings.tab.general": "General",
    "settings.tab.tracking": "Tracking & Quota",
    "settings.tab.about": "About & Updates",
    "settings.searchPlaceholder": "Search settings...",
    "settings.noMatch": "No settings match \"{query}\".",
    "settings.saved": "Settings saved.",
    "settings.saveFailed": "Failed to save settings: {error}",

    "settings.language.title": "Language",
    "settings.language.desc": "Choose the display language for GFlow Studio.",
    "settings.language.en": "English",
    "settings.language.vi": "Tiếng Việt",

    "settings.defaultTab.title": "Default tab",
    "settings.defaultTab.desc": "Tab opened automatically when GFlow Studio launches.",

    "settings.compactLayout.title": "Compact layout",
    "settings.compactLayout.desc": "Reduce card padding and table row height to fit more data on screen.",

    "settings.lowCredit.title": "Low credit warning threshold",
    "settings.lowCredit.desc": "Highlight accounts and show alerts when remaining credits fall below this amount.",

    "settings.trackerInterval.title": "Background tracker interval",
    "settings.trackerInterval.desc": "How often the local tracker polls active profiles for credit changes.",
    "settings.trackerInterval.5": "Every 5 minutes",
    "settings.trackerInterval.10": "Every 10 minutes",
    "settings.trackerInterval.15": "Every 15 minutes",
    "settings.trackerInterval.30": "Every 30 minutes",

    "settings.scheduledTask.title": "Windows scheduled task",
    "settings.scheduledTask.desc": "Run the credit tracker automatically in the background at Windows sign-in.",
    "settings.scheduledTask.statusOn": "Scheduled",
    "settings.scheduledTask.statusOff": "Not scheduled",

    "settings.about.upToDate": "Up to date",
    "settings.about.updateAvailable": "Update available: v{version}",
    "settings.about.checking": "Checking...",
    "settings.about.updated": "Updated to v{version}",
    "settings.about.checkError": "Check failed",
    "settings.about.checkBtn": "Check for updates",
    "settings.about.updateBtn": "Update to v{version}",
    "settings.about.releaseNotes": "Release notes",
    "settings.about.noReleaseNotes": "No release notes available for this version.",

    "settings.updateChannel.title": "Update channel",
    "settings.updateChannel.desc": "Select Stable for tested releases or Beta for early preview builds.",
    "settings.updateChannel.stable": "Stable",
    "settings.updateChannel.beta": "Beta",

    "settings.autoCheck.title": "Automatically check for updates",
    "settings.autoCheck.desc": "Periodically check GitHub releases in the background when Studio opens.",

    "settings.checkInterval.title": "Auto-check interval",
    "settings.checkInterval.desc": "Minimum time between automatic update checks.",
    "settings.checkInterval.6": "Every 6 hours",
    "settings.checkInterval.12": "Every 12 hours",
    "settings.checkInterval.24": "Every 24 hours",
  },

  vi: {
    // Brand & Common
    "app.name": "GFlow Studio",
    "common.refresh": "Làm mới",
    "common.save": "Lưu",
    "common.saving": "Đang lưu...",
    "common.cancel": "Hủy",
    "common.close": "Đóng",
    "common.loading": "Đang tải...",
    "common.copy": "Sao chép",
    "common.copied": "Đã sao chép!",
    "common.delete": "Xóa",
    "common.remove": "Gỡ bỏ",
    "common.confirm": "Xác nhận",
    "common.apply": "Áp dụng",
    "common.reset": "Đặt lại",
    "common.dismiss": "Bỏ qua",
    "common.export": "Xuất dữ liệu",
    "common.import": "Nhập dữ liệu",
    "common.search": "Tìm kiếm...",
    "common.noData": "Không có dữ liệu",
    "common.error": "Lỗi",
    "common.success": "Thành công",
    "common.enabled": "Đang bật",
    "common.disabled": "Đang tắt",
    "common.enable": "Bật",
    "common.disable": "Tắt",
    "common.show": "Hiện",
    "common.hide": "Ẩn",
    "common.credits": "credit",
    "common.credit": "credit",
    "common.min": "phút",
    "common.hours": "giờ",
    "common.days": "ngày",
    "common.perDay": "/ ngày",
    "common.unknown": "Không rõ",

    // Navigation Tabs
    "nav.overview": "Tổng quan",
    "nav.requests": "Nhật ký",
    "nav.accounts": "Tài khoản & Credit",
    "nav.generations": "Sản phẩm",
    "nav.generate": "Tạo nhanh",
    "nav.film": "Phim",
    "nav.usage": "Thống kê",
    "nav.pricing": "Bảng giá",
    "nav.settings": "Cài đặt",

    // Update Banner
    "banner.updateAvailable": "Có bản cập nhật mới: v{version}",
    "banner.updateNow": "Cập nhật ngay",
    "banner.updating": "Đang cập nhật...",
    "banner.viewRelease": "Ghi chú phát hành",
    "banner.updated": "Đã cập nhật lên v{version}. Tải lại trang để dùng phiên bản mới.",
    "banner.staleData": "Đang hiển thị dữ liệu lưu đệm. Nhấn Làm mới để lấy credit trực tiếp.",

    // Global Filters & Time Presets
    "filter.allTime": "Toàn thời gian",
    "filter.today": "Hôm nay",
    "filter.yesterday": "Hôm qua",
    "filter.7d": "7 ngày qua",
    "filter.30d": "30 ngày qua",
    "filter.thisWeek": "Tuần này",
    "filter.lastWeek": "Tuần trước",
    "filter.thisMonth": "Tháng này",
    "filter.lastMonth": "Tháng trước",
    "filter.custom": "Tùy chọn",
    "filter.from": "Từ ngày",
    "filter.to": "Đến ngày",
    "filter.allAccounts": "Tất cả tài khoản",
    "filter.allSources": "Tất cả nguồn",
    "filter.allModels": "Tất cả model",
    "filter.allStatuses": "Tất cả trạng thái",
    "filter.allKinds": "Tất cả media",
    "filter.videos": "Video",
    "filter.images": "Hình ảnh",

    // Overview & Analytics
    "overview.title": "Tổng quan Studio",
    "overview.kpi.poolCredits": "Tổng quỹ Credit",
    "overview.kpi.spentTracked": "Credit đã tiêu",
    "overview.kpi.remaining": "Credit còn lại",
    "overview.kpi.activeAccount": "Tài khoản đang dùng",
    "overview.kpi.requests": "Tổng lượt yêu cầu",
    "overview.kpi.generations": "Sản phẩm đã tạo",
    "overview.kpi.burnRate": "Tốc độ tiêu hao",
    "overview.kpi.estDaysLeft": "Ước tính còn lại",
    "overview.kpi.successRate": "Tỉ lệ thành công",
    "overview.kpi.avgCost": "Chi phí TB / Lượt",
    "overview.sparkline.dailySpend": "Chi tiêu Credit theo ngày",
    "overview.heatmap.title": "Bản đồ nhiệt hoạt động",
    "overview.heatmap.less": "Ít",
    "overview.heatmap.more": "Nhiều",
    "overview.heatmap.peakDay": "Ngày cao điểm",
    "overview.chart.modelDist": "Phân bổ theo Model",
    "overview.chart.costDist": "Phân bổ chi phí",
    "overview.table.modelStats": "Thống kê chi tiết Model",
    "overview.table.model": "Model",
    "overview.table.requests": "Số lượt",
    "overview.table.credits": "Credit",
    "overview.table.share": "Tỉ trọng",
    "overview.table.avgReq": "TB / Lượt",
    "overview.insights.title": "Gợi ý tối ưu",
    "overview.insights.lowCredit": "Tài khoản đang dùng còn dưới {threshold} credit. Nên chuyển sang tài khoản khác.",
    "overview.insights.liteSavings": "Dùng Veo 3.1 Lite cho bản nháp giúp tiết kiệm đến 60% lượng credit.",
    "overview.insights.healthy": "Quỹ credit ổn định trên {count} tài khoản đang hoạt động.",

    // Accounts & Credits
    "accounts.title": "Tài khoản & Credit",
    "accounts.active": "Tài khoản đang dùng",
    "accounts.pool": "Quỹ Credit",
    "accounts.total": "Tổng cộng",
    "accounts.spent": "Đã dùng",
    "accounts.remaining": "Còn lại",
    "accounts.burnRate": "Tốc độ tiêu hao",
    "accounts.estDaysLeft": "Dự kiến còn",
    "accounts.searchPlaceholder": "Tìm tài khoản theo tên hoặc email...",
    "accounts.filter.all": "Tất cả",
    "accounts.filter.active": "Đang dùng",
    "accounts.filter.hasCredits": "Còn credit",
    "accounts.filter.lowCredits": "Sắp hết",
    "accounts.action.switch": "Chuyển",
    "accounts.action.verify": "Kiểm tra",
    "accounts.action.remove": "Gỡ",
    "accounts.action.add": "Thêm tài khoản",
    "accounts.action.refreshAll": "Làm mới credit",
    "accounts.badge.active": "Đang dùng",
    "accounts.badge.verified": "Phiên hợp lệ",
    "accounts.badge.expired": "Hết hạn",
    "accounts.badge.low": "Sắp hết",
    "accounts.col.account": "Tài khoản",
    "accounts.col.credits": "Credit",
    "accounts.col.session": "Phiên đăng nhập",
    "accounts.col.lastUsed": "Dùng gần nhất",
    "accounts.col.actions": "Thao tác",
    "accounts.modal.addTitle": "Thêm tài khoản Google Flow",
    "accounts.modal.profileName": "Tên hồ sơ (Profile)",
    "accounts.modal.emailHint": "Nhãn gợi nhớ hoặc email Google (tùy chọn)",
    "accounts.empty": "Không có tài khoản nào khớp bộ lọc.",

    // Requests Log
    "requests.title": "Nhật ký yêu cầu",
    "requests.searchPlaceholder": "Tìm theo prompt, model, tài khoản hoặc ghi chú...",
    "requests.col.time": "Thời gian",
    "requests.col.profile": "Tài khoản",
    "requests.col.action": "Hành động",
    "requests.col.model": "Model",
    "requests.col.before": "Trước",
    "requests.col.after": "Sau",
    "requests.col.used": "Đã dùng",
    "requests.col.status": "Trạng thái",
    "requests.col.note": "Ghi chú",
    "requests.status.success": "Thành công",
    "requests.status.failed": "Thất bại",
    "requests.status.pending": "Đang chờ",
    "requests.status.running": "Đang chạy",
    "requests.empty": "Chưa có yêu cầu nào trong khoảng thời gian này.",

    // Generations & Quick Generate
    "generations.title": "Sản phẩm đã tạo",
    "generations.searchPlaceholder": "Tìm sản phẩm theo prompt hoặc ID...",
    "generations.empty": "Chưa tìm thấy sản phẩm nào trên máy.",
    "generate.title": "Tạo nhanh",
    "generate.prompt": "Mô tả (Prompt)",
    "generate.promptPlaceholder": "Mô tả cảnh quay, chuyển động máy, ánh sáng và chủ thể...",
    "generate.model": "Model",
    "generate.aspect": "Tỉ lệ khung hình",
    "generate.duration": "Thời lượng",
    "generate.profile": "Tài khoản thực hiện",
    "generate.submit": "Gửi cho Agent",

    // Pricing & Cost Estimator
    "pricing.title": "Bảng giá & Ước tính chi phí",
    "pricing.subtitle": "So sánh mức tiêu hao credit giữa các gói Google Flow và ước tính chi phí hàng loạt.",
    "pricing.tier.ultra": "AI Ultra",
    "pricing.tier.pro": "AI Pro",
    "pricing.tier.free": "Miễn phí / Dùng thử",
    "pricing.model.veoLite": "Veo 3.1 Lite",
    "pricing.model.veoFast": "Veo 3.1 Fast",
    "pricing.model.veoQuality": "Veo 3.1 Quality",
    "pricing.model.omni": "Flow Omni",
    "pricing.model.nanoBanana": "Nano Banana (Ảnh)",
    "pricing.model.upscale": "Nâng cấp chất lượng (Upscale)",
    "pricing.model.extend": "Kéo dài video (Extend)",
    "pricing.estimator.title": "Công cụ ước tính chi phí",
    "pricing.estimator.model": "Model",
    "pricing.estimator.tier": "Gói tài khoản",
    "pricing.estimator.clips": "Số lượng clip / ảnh",
    "pricing.estimator.duration": "Thời lượng mỗi clip",
    "pricing.estimator.totalCost": "Tổng chi phí dự kiến",
    "pricing.estimator.perUnit": "Chi phí mỗi sản phẩm",
    "pricing.estimator.remainingAfter": "Quỹ còn lại sau khi tạo",
    "pricing.estimator.sufficient": "Đủ credit",
    "pricing.estimator.insufficient": "Không đủ credit",

    // Usage Tab
    "usage.title": "Thống kê sử dụng & Đối soát",
    "usage.granularity.day": "Ngày",
    "usage.granularity.week": "Tuần",
    "usage.granularity.month": "Tháng",
    "usage.source.google": "Nhật ký Google One",
    "usage.source.tracker": "Theo dõi cục bộ",
    "usage.reconcile.title": "Đối soát số dư",
    "usage.reconcile.allowance": "Hạn mức tháng",
    "usage.reconcile.balance": "Số dư hiện tại",
    "usage.reconcile.cutoff": "Ngày chốt chu kỳ",
    "usage.reconcile.extra": "Credit bổ sung",
    "usage.reconcile.expected": "Dự kiến",
    "usage.reconcile.actual": "Thực tế",
    "usage.reconcile.diff": "Chênh lệch",
    "usage.tracker.title": "Trình theo dõi nền",
    "usage.tracker.running": "Đang chạy",
    "usage.tracker.stopped": "Đã dừng",
    "usage.tracker.lastSync": "Đồng bộ gần nhất",
    "usage.tracker.start": "Bật theo dõi",
    "usage.tracker.stop": "Tạm dừng",
    "usage.tracker.syncNow": "Đồng bộ ngay",
    "usage.import.title": "Nhập CSV hoạt động Google One",
    "usage.import.accountLabel": "Nhãn tài khoản",
    "usage.import.csvLabel": "Dán nội dung CSV hoặc chọn tệp",
    "usage.import.copyScript": "Sao chép script xuất dữ liệu",
    "usage.import.showScript": "Hiện mã script",
    "usage.import.hideScript": "Ẩn mã script",
    "usage.import.btn": "Nhập CSV",
    "usage.import.clear": "Xóa dữ liệu",

    // Settings Tab
    "settings.tab.general": "Chung",
    "settings.tab.tracking": "Theo dõi & Hạn mức",
    "settings.tab.about": "Thông tin & Cập nhật",
    "settings.searchPlaceholder": "Tìm kiếm cài đặt...",
    "settings.noMatch": "Không tìm thấy cài đặt nào khớp với \"{query}\".",
    "settings.saved": "Đã lưu cài đặt.",
    "settings.saveFailed": "Lưu cài đặt thất bại: {error}",

    "settings.language.title": "Ngôn ngữ",
    "settings.language.desc": "Chọn ngôn ngữ hiển thị cho giao diện GFlow Studio.",
    "settings.language.en": "English",
    "settings.language.vi": "Tiếng Việt",

    "settings.defaultTab.title": "Tab mặc định",
    "settings.defaultTab.desc": "Tab được mở sẵn khi khởi động GFlow Studio.",

    "settings.compactLayout.title": "Giao diện thu gọn",
    "settings.compactLayout.desc": "Giảm khoảng cách thẻ và chiều cao hàng bảng để hiển thị nhiều thông tin hơn.",

    "settings.lowCredit.title": "Ngưỡng cảnh báo sắp hết credit",
    "settings.lowCredit.desc": "Đánh dấu tài khoản và hiển thị cảnh báo khi credit còn lại thấp hơn mức này.",

    "settings.trackerInterval.title": "Chu kỳ theo dõi nền",
    "settings.trackerInterval.desc": "Tần suất trình theo dõi cục bộ kiểm tra biến động credit của các tài khoản.",
    "settings.trackerInterval.5": "Mỗi 5 phút",
    "settings.trackerInterval.10": "Mỗi 10 phút",
    "settings.trackerInterval.15": "Mỗi 15 phút",
    "settings.trackerInterval.30": "Mỗi 30 phút",

    "settings.scheduledTask.title": "Tác vụ định kỳ Windows",
    "settings.scheduledTask.desc": "Tự động chạy trình theo dõi credit ở chế độ nền khi đăng nhập Windows.",
    "settings.scheduledTask.statusOn": "Đã kích hoạt",
    "settings.scheduledTask.statusOff": "Chưa kích hoạt",

    "settings.about.upToDate": "Đã cập nhật mới nhất",
    "settings.about.updateAvailable": "Có bản cập nhật: v{version}",
    "settings.about.checking": "Đang kiểm tra...",
    "settings.about.updated": "Đã cập nhật lên v{version}",
    "settings.about.checkError": "Kiểm tra thất bại",
    "settings.about.checkBtn": "Kiểm tra cập nhật",
    "settings.about.updateBtn": "Cập nhật lên v{version}",
    "settings.about.releaseNotes": "Ghi chú phát hành",
    "settings.about.noReleaseNotes": "Không có ghi chú phát hành cho phiên bản này.",

    "settings.updateChannel.title": "Kênh cập nhật",
    "settings.updateChannel.desc": "Chọn Ổn định cho các bản phát hành chính thức hoặc Beta để trải nghiệm sớm.",
    "settings.updateChannel.stable": "Ổn định (Stable)",
    "settings.updateChannel.beta": "Thử nghiệm (Beta)",

    "settings.autoCheck.title": "Tự động kiểm tra cập nhật",
    "settings.autoCheck.desc": "Tự động kiểm tra bản phát hành mới trên GitHub khi mở Studio.",

    "settings.checkInterval.title": "Tần suất kiểm tra tự động",
    "settings.checkInterval.desc": "Khoảng thời gian tối thiểu giữa các lần tự động kiểm tra cập nhật.",
    "settings.checkInterval.6": "Mỗi 6 giờ",
    "settings.checkInterval.12": "Mỗi 12 giờ",
    "settings.checkInterval.24": "Mỗi 24 giờ",
  },
};

export function getLang(): Lang {
  return currentLang;
}

export function setLang(lang: Lang): void {
  currentLang = lang;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, lang);
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let text = DICT[currentLang]?.[key] ?? DICT.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      if (v !== undefined && v !== null) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
  }
  return text;
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(currentLang === "vi" ? "vi-VN" : "en-US").format(n);
}

export function fmtDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(currentLang === "vi" ? "vi-VN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function fmtDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(currentLang === "vi" ? "vi-VN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
