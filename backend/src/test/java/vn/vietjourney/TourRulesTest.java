package vn.vietjourney;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.*;
import static vn.vietjourney.Data.*;

class TourRulesTest {
    @Test
    void validatesDestinationsAndDoesNotDoubleCountTickets() throws Exception {
        var rules = new TourRules();
        var request = rules.request(doc("destination", "Đà Nẵng", "days", 3, "people", 2, "budget", 8000000,
            "costSettings", doc("arrivalPerPerson", 1500000, "activitiesPerPersonDay", 150000)));
        rules.validate(request, 400, "INVALID_INPUT");
        var audit = rules.budget(request, 600000);
        assertThat(n(audit, "total")).isEqualTo(8000000);
        assertThat(n(audit, "activityBuffer")).isEqualTo(300000);
        assertThat(n(object(audit.get("breakdown")), "arrival")).isEqualTo(3000000);
        assertThat(rules.desired("giảm ngân sách 1 triệu, cho 4 người", request, doc()))
            .containsEntry("budget", 7000000d).containsEntry("people", 4d);
        assertThatThrownBy(() -> rules.validate(rules.request(doc("destination", "__proto__")), 400, "INVALID_INPUT"))
            .isInstanceOf(ApiException.class);
    }

    @Test
    void recomputesCostsAndResolvesOnlyCatalogCitations() throws Exception {
        var rules = new TourRules();
        var request = doc("destination", "Đà Nẵng", "days", 1, "people", 2, "budget", 8000000);
        var activities = List.of(
            doc("time", "08:00", "name", "Biển Mỹ Khê", "description", "Dạo bộ", "cost", 100000,
                "category", "activities", "placeId", "my-khe", "sourceIds", List.of("untrusted")),
            doc("time", "12:00", "name", "Bữa trưa", "description", "Ăn trưa", "cost", 800000,
                "category", "food", "placeId", "my-khe"));
        var trip = rules.canonical(doc("request", request, "itinerary", doc("title", "Đà Nẵng", "summary", "",
            "days", List.of(doc("day", 1, "title", "Ngày 1", "activities", activities)))), doc());
        var day = rows(object(trip.get("itinerary")).get("days")).get(0);
        var actual = rows(day.get("activities"));
        assertThat(actual.get(0).get("sourceIds")).isEqualTo(List.of("vn-danang"));
        assertThat(n(actual.get(1), "cost")).isZero();
        assertThat(actual.get(1).get("sourceIds")).isEqualTo(List.of());
    }

    @Test
    void fitsGeneratedTourToBudgetAndReportsAnUnaffordableMinimum() throws Exception {
        var rules = new TourRules();
        var request = rules.request(doc("destination", "Đà Nẵng", "days", 1, "people", 1, "budget", 800000,
            "costSettings", doc("arrivalKnown", true, "activitiesPerPersonDay", 150000)));
        rules.checkGenerationBudget(request);
        var activities = List.of(
            doc("time", "08:00", "name", "Điểm đầu tiên", "description", "Tham quan", "cost", 219500, "category", "activities"),
            doc("time", "14:00", "name", "Điểm thứ hai", "description", "Tham quan", "cost", 90000, "category", "activities"));
        var response = doc("requestId", "n8n-id", "itinerary", doc("title", "Đà Nẵng", "summary", "Chi phí cũ",
            "days", List.of(doc("day", 1, "title", "Ngày 1", "activities", activities))));
        var result = rules.generatedTrip(response, request, "trip-id");
        var audit = object(result.get("budgetAudit"));
        assertThat(audit).containsEntry("overBudget", false).containsEntry("remaining", 500d);
        assertThat(result).containsEntry("tripId", "trip-id").containsEntry("requestId", "n8n-id").containsEntry("revision", 0);
        var day = rows(object(result.get("itinerary")).get("days")).get(0);
        var fitted = rows(day.get("activities"));
        assertThat(integer(fitted.get(0), "cost")).isEqualTo(219500);
        assertThat(integer(fitted.get(1), "cost")).isZero();
        assertThat(fitted.get(1).getString("name")).contains("Thời gian tự do");
        request.put("budget", 500000);
        assertThatThrownBy(() -> rules.checkGenerationBudget(request)).isInstanceOfSatisfying(ApiException.class, error -> {
            assertThat(error.code).isEqualTo("BUDGET_INSUFFICIENT");
            assertThat(error.getMessage()).contains("200.000");
        });
    }

    @Test
    void budgetsPublishedMealForTheGroupAndEstimatesOtherMeals() throws Exception {
        var rules = new TourRules();
        var request = rules.request(doc("destination", "Huế", "days", 1, "people", 2, "budget", 3000000));
        var meal = doc("time", "12:00", "name", "Ăn trưa tại Madam Thu 2", "description", "Món gợi ý: Bún thịt nướng.",
            "cost", 1000, "category", "food", "location", "Madam Thu 2, 04 Võ Thị Sáu, Huế");
        var itinerary = doc("title", "Huế", "summary", "", "days", List.of(doc("day", 1, "title", "Ngày 1", "activities", List.of(meal))));
        var result = rules.generatedTrip(doc("itinerary", itinerary), request, "trip-id");
        var audit = object(result.get("budgetAudit"));
        assertThat(object(audit.get("mealBudget"))).containsEntry("menuTotal", 130000L)
            .containsEntry("remainingEstimate", 266667L).containsEntry("pricedMeals", 1);
        assertThat(n(object(audit.get("breakdown")), "food")).isEqualTo(396667);
        meal.put("description", "Món gợi ý: Món không có trong thực đơn.");
        meal.put("mealEstimate", doc("total", 1));
        var unknown = rules.generatedTrip(doc("itinerary", itinerary), request, "trip-id");
        var fallback = object(unknown.get("budgetAudit"));
        assertThat(fallback).doesNotContainKey("mealBudget");
        assertThat(n(object(fallback.get("breakdown")), "food")).isEqualTo(400000);
    }

    @Test
    void usesProviderMenuOnlyForTheMatchedBranchAndPreservesItOnRecalculation() throws Exception {
        var rules = new TourRules();
        var venue = RestaurantMenus.venue("4-MENU123", doc("id", "4-MENU123", "name", "Quán Kiểm Thử", "currency", "VND",
            "address", doc("full", "12 Nguyễn Trãi, Cần Thơ"), "latitude", 10.03, "longitude", 105.78,
            "url", "https://food.grab.com/vn/vi/restaurant/quan-kiem-thu/4-MENU123", "fetched_at", "2026-11-19T16:50:00Z",
            "menu", List.of(doc("available", true, "items", List.of(
                doc("name", "Cơm gà", "available", true, "price", 42000, "discounted_price", 40000),
                doc("name", "Cơm heo", "available", false, "price", 40000),
                doc("name", "Cơm bò", "available", true, "price", 50000, "option_groups", List.of(doc("min", 1))))))));
        assertThat(rows(venue.get("prices"))).hasSize(2);
        assertThat(rows(venue.get("prices")).get(0)).containsEntry("checkedAt", "2026-11-19").containsEntry("amount", 42000L);
        assertThat(rules.venueOptions("Cần Thơ", List.of(venue)).get(0)).containsKey("menu");
        var request = rules.request(doc("destination", "Cần Thơ", "days", 1, "people", 2, "budget", 3000000));
        var meal = doc("time", "12:00", "name", "Ăn trưa tại Quán Kiểm Thử", "description", "Món gợi ý: Cơm gà.",
            "cost", 0, "category", "food", "location", "Quán Kiểm Thử, 12 Nguyễn Trãi, Cần Thơ");
        var raw = doc("itinerary", doc("title", "Cần Thơ", "summary", "", "days",
            List.of(doc("day", 1, "title", "Ngày 1", "activities", List.of(meal)))));
        var result = rules.generatedTrip(raw, request, "trip-id", List.of(venue));
        var audit = object(result.get("budgetAudit"));
        assertThat(object(audit.get("mealBudget"))).containsEntry("menuTotal", 84000L).containsEntry("includesDeliveryPrices", true);
        var recalculated = rules.canonical(result, doc(), rules.savedRestaurantMenus(result));
        assertThat(recalculated.get("budgetAudit")).isEqualTo(audit);
        assertThat(object(rules.canonical(result, doc()).get("budgetAudit"))).doesNotContainKey("mealBudget");
        meal.put("location", "Quán Kiểm Thử, 99 Nguyễn Trãi, Cần Thơ");
        var otherBranch = rules.generatedTrip(raw, request, "trip-id", List.of(venue));
        assertThat(object(otherBranch.get("budgetAudit"))).doesNotContainKey("mealBudget");
    }

    @Test
    void normalizesVndMenuPricesWhenProviderReturnsReducedUnits() {
        var venue = RestaurantMenus.venue("4-MENU123", doc("id", "4-MENU123", "name", "Quán Kiểm Thử", "currency", "VND",
            "address", doc("full", "12 Nguyễn Trãi, Cần Thơ"), "latitude", 10.03, "longitude", 105.78,
            "url", "https://food.grab.com/vn/vi/restaurant/quan-kiem-thu/4-MENU123",
            "menu", List.of(doc("available", true, "items", List.of(
                doc("name", "Seafood fried rice", "available", true, "price", 850),
                doc("name", "Steamed Chicken Rice with Scallions", "available", true, "price", 750),
                doc("name", "Mixed Noodles With Sausage", "available", true, "price", 400),
                doc("name", "Extra Rice", "available", true, "price", 50),
                doc("name", "Lemon Tea", "available", true, "price", 150))))));
        assertThat(rows(venue.get("prices"))).anySatisfy(price ->
            assertThat(price).containsEntry("label", "Seafood fried rice").containsEntry("amount", 85000L).containsEntry("main", true));
        assertThat(rows(venue.get("prices"))).anySatisfy(price ->
            assertThat(price).containsEntry("label", "Lemon Tea").containsEntry("amount", 15000L).containsEntry("main", false));
        assertThat(rows(venue.get("prices"))).anySatisfy(price ->
            assertThat(price).containsEntry("label", "Extra Rice").containsEntry("amount", 5000L).containsEntry("main", false));
    }

    @Test
    void attachesCheckedVenueDetailsAndPublishedRatesWithoutTrustingModelCoordinates() throws Exception {
        var rules = new TourRules();
        var request = rules.request(doc("destination", "Huế", "days", 1, "people", 2, "budget", 8000000));
        var activities = List.of(
            doc("time", "08:00", "name", "Tham quan Đại Nội Huế", "description", "Thăm cung điện", "cost", 450000,
                "category", "activities", "venue", doc("latitude", 0, "prices", List.of(doc("amount", 1)))),
            doc("time", "12:00", "name", "Ăn trưa tại Madam Thu 2", "description", "Thử món Huế", "cost", 0,
                "category", "food", "location", "04 Võ Thị Sáu, Huế"),
            doc("time", "17:00", "name", "Nhận phòng", "description", "Nghỉ ngơi", "cost", 0,
                "category", "accommodation", "location", "Khách sạn trung tâm, Huế"),
            doc("time", "19:00", "name", "Quán ăn chưa biết", "description", "Ăn tối", "cost", 0,
                "category", "food", "location", "Quán ăn Số 12, Huế", "venue", doc("latitude", 0)));
        var itinerary = rules.itinerary(doc("title", "Huế", "summary", "", "days",
            List.of(doc("day", 1, "title", "Ngày 1", "activities", activities))), request);
        var actual = rows(rows(itinerary.get("days")).get(0).get("activities"));
        var palace = object(actual.get(0).get("venue"));
        assertThat(palace).containsEntry("latitude", 16.468d).containsEntry("id", "hue-1");
        assertThat(integer(rows(palace.get("prices")).get(0), "amount")).isEqualTo(200000);
        assertThat(integer(actual.get(0), "cost")).isEqualTo(450000);
        assertThat(object(actual.get(1).get("venue")).getString("address")).isEqualTo("04 Võ Thị Sáu, Huế");
        assertThat(rows(object(actual.get(1).get("venue")).get("prices"))).anySatisfy(price ->
            assertThat(price).containsEntry("label", "Nem lụi").containsEntry("amount", 110000).containsEntry("unit", "5 xiên"));
        assertThat(object(actual.get(2).get("venue"))).containsEntry("suggested", true);
        assertThat(actual.get(3)).doesNotContainKey("venue");
        assertThat(rules.venueOptions("Huế")).anySatisfy(option -> assertThat(option).containsEntry("category", "food"));
    }
}
