package vn.vietjourney;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static vn.vietjourney.Data.doc;

class TripMailContentTest {
    @Test
    void rendersReadableHtmlAndPreservesTheSavedBudgetInPlainText() {
        var meal = doc("label", "Mì Quảng", "quantity", 2, "amount", 65000, "total", 130000,
            "sourceUrl", "https://example.test/menu?a=1&b=2");
        var activity = doc("time", "12:00", "name", "Ăn trưa", "category", "food",
            "description", "Dòng đầu <img src=x>\nDòng tiếp theo", "location", "Đà Nẵng", "mealEstimate", meal);
        var trip = doc("request", doc("people", 2, "days", 2, "startDate", "2026-12-01"),
            "itinerary", doc("summary", "Tóm tắt & lịch trình", "days", List.of(
                doc("day", 1, "title", "Tham quan", "activities", List.of(activity)),
                doc("day", 2, "title", "Trở về", "activities", List.of()))),
            "budgetAudit", doc("total", 2450000, "budget", 3000000, "remaining", 550000,
                "breakdown", doc("food", 420000, "reserve", 300000)),
            "warnings", List.of("Giá có thể thay đổi"),
            "sources", List.of(doc("title", "Nguồn kiểm tra", "url", "javascript:alert(1)")));
        var email = TripMailContent.render(trip, "Đà Nẵng <2 ngày>", 4);
        assertThat(email.html()).contains("<html lang=\"vi\">", "Ngân sách cả nhóm", "scope=\"row\"",
                "Ngày 1 · Tham quan", "Ngày 2 · Trở về", "2.450.000 đ", "550.000 đ", "420.000 đ",
                "Đà Nẵng &lt;2 ngày&gt;", "&lt;img src=x&gt;<br>Dòng tiếp theo",
                "https://example.test/menu?a=1&amp;b=2", "Nguồn kiểm tra")
            .doesNotContain("<pre", "<img", "javascript:");
        assertThat(email.plain()).contains("Bản 4", "2.450.000 đ", "130.000 đ", "Nguồn kiểm tra")
            .doesNotContain("<h2", "javascript:");
    }
}
