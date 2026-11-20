package vn.vietjourney;

import org.bson.Document;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;

import static vn.vietjourney.Data.*;

@Component
final class TourRules {
    private static final List<String> RATES = List.of("activitiesPerPersonDay", "arrivalPerPerson",
        "roomPerNight", "foodPerPersonDay", "localTransportPerDay");
    private static final Set<String> CATEGORIES = Set.of("food", "transport", "accommodation", "activities");
    private static final Set<String> CHANGES = Set.of("days", "people", "budget", "pace", "transport", "interests");
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private final Document catalog;
    private final VenueCatalog venues;

    TourRules() throws IOException {
        try (var input = new ClassPathResource("catalog.json").getInputStream()) {
            catalog = Document.parse(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        }
        venues = new VenueCatalog();
    }

    Document context(String city) {
        return object(catalog.get(city));
    }

    List<Document> venueOptions(String city) {
        return venues.promptOptions(city);
    }

    List<Document> venueOptions(String city, List<Document> nearby) {
        return venues.promptOptions(city, nearby);
    }

    Document request(Document raw) {
        Object destination = raw.get("destination");
        if (destination instanceof Map<?, ?>) destination = object(destination).get("name");
        var costs = object(raw.get("costSettings"));
        return doc("destination", text(destination, 80), "days", requiredNumber(raw, "days"),
            "people", requiredNumber(raw, "people"), "budget", requiredNumber(raw, "budget"),
            "transport", fallback(raw, "transport", "Ô tô", 40),
            "interests", list(raw.get("interests")).stream().limit(8).map(v -> text(v, 50)).toList(),
            "email", text(raw.get("email"), 254), "sendEmail", flag(raw, "sendEmail"),
            "startDate", text(raw.get("startDate"), 10), "pace", fallback(raw, "pace", "Cân bằng", 30),
            "origin", text(raw.get("origin"), 80), "costSettings", doc(
                "activitiesPerPersonDay", rate(costs, "activitiesPerPersonDay", 0),
                "arrivalPerPerson", rate(costs, "arrivalPerPerson", 0),
                "arrivalKnown", flag(costs, "arrivalKnown"),
                "roomPerNight", rate(costs, "roomPerNight", 600000),
                "peoplePerRoom", rate(costs, "peoplePerRoom", 2),
                "accommodationIncluded", flag(costs, "accommodationIncluded"),
                "foodPerPersonDay", rate(costs, "foodPerPersonDay", 200000),
                "localTransportPerDay", rate(costs, "localTransportPerDay", 300000),
                "reservePercent", rate(costs, "reservePercent", 10)));
    }

    private static double requiredNumber(Document raw, String key) {
        return raw.containsKey(key) ? n(raw, key) : Double.NaN;
    }

    private static double rate(Document raw, String key, double fallback) {
        return raw.containsKey(key) ? n(raw, key) : fallback;
    }

    private static String fallback(Document raw, String key, String fallback, int length) {
        var value = string(raw.get(key));
        return text(value.isEmpty() ? fallback : value, length);
    }

    void validate(Document request, int status, String code) {
        String message = validationMessage(request);
        if (message != null) throw new ApiException(status, code, message);
    }

    private String validationMessage(Document r) {
        if (!catalog.containsKey(r.getString("destination"))) return "Chọn điểm đến có trong danh mục.";
        if (!whole(n(r, "days"), 1, 14)) return "Số ngày từ 1 đến 14.";
        if (!whole(n(r, "people"), 1, 20)) return "Số người từ 1 đến 20.";
        if (!between(n(r, "budget"), 500000, 1e9)) return "Ngân sách từ 500.000 đến 1 tỷ đồng.";
        if (flag(r, "sendEmail") && !validEmail(r.getString("email"))) return "Cần email hợp lệ khi chọn gửi lịch trình.";
        String date = r.getString("startDate");
        if (!date.isEmpty()) {
            try {
                if (!LocalDate.parse(date).toString().equals(date)) return "Ngày khởi hành không hợp lệ.";
            } catch (java.time.DateTimeException e) {
                return "Ngày khởi hành không hợp lệ.";
            }
        }
        var costs = object(r.get("costSettings"));
        for (String key : RATES) {
            if (!between(n(costs, key), 0, 1e8)) return "Đơn giá dự toán không hợp lệ: " + key;
        }
        if (!whole(n(costs, "peoplePerRoom"), 1, 6)) return "Số người mỗi phòng từ 1 đến 6.";
        if (!between(n(costs, "reservePercent"), 0, 30)) return "Dự phòng từ 0 đến 30%.";
        if (n(r, "days") > 1 && !flag(costs, "accommodationIncluded") && n(costs, "roomPerNight") == 0) {
            return "Nhập đơn giá phòng hoặc chọn đã có chỗ ở.";
        }
        return n(costs, "foodPerPersonDay") == 0 ? "Cần dự toán ăn uống lớn hơn 0." : null;
    }

    static boolean validEmail(String value) {
        return value.length() <= 254 && EMAIL.matcher(value).matches();
    }

    static boolean between(double value, double min, double max) {
        return value >= min && value <= max;
    }

    static boolean whole(double value, double min, double max) {
        return between(value, min, max) && Math.rint(value) == value;
    }

    Document itinerary(Object raw, Document request) {
        return itinerary(raw, request, List.of());
    }

    private Document itinerary(Object raw, Document request, List<Document> nearby) {
        Document input;
        try {
            input = raw instanceof String value
                ? Document.parse(value.replaceFirst("(?i)^\\s*```(?:json)?\\s*", "").replaceFirst("\\s*```\\s*$", ""))
                : object(raw);
        } catch (RuntimeException e) {
            throw invalidItinerary();
        }
        long days = integer(request, "days");
        if (!(input.get("title") instanceof String title) || title.isBlank()
            || !(input.get("summary") instanceof String summary) || list(input.get("days")).size() != days) {
            throw invalidItinerary();
        }
        String city = request.getString("destination");
        var context = context(city);
        boolean suggestHotel = !flag(object(request.get("costSettings")), "accommodationIncluded");
        var result = new ArrayList<Document>();
        int day = 1;
        for (var inputDay : rows(input.get("days"))) {
            var activities = rows(inputDay.get("activities"));
            if (!same(inputDay.get("day"), day) || !(inputDay.get("title") instanceof String dayTitle)
                || activities.isEmpty() || activities.size() > 12) throw invalidItinerary();
            var cleaned = new ArrayList<Document>();
            String previous = "00:00";
            for (var activity : activities) {
                var clean = activity(activity, context, previous);
                boolean suggest = !"accommodation".equals(clean.get("category")) || suggestHotel;
                venues.describe(clean, city, string(activity.get("placeId")), suggest, nearby);
                var meal = venues.meal(clean, integer(request, "people"));
                if (meal != null) clean.put("mealEstimate", meal);
                cleaned.add(clean);
                previous = clean.getString("time");
            }
            result.add(doc("day", day++, "title", cut(dayTitle, 200), "activities", cleaned));
        }
        var tips = list(input.get("tips")).stream().filter(String.class::isInstance)
            .map(String.class::cast).limit(10).map(tip -> cut(tip, 500)).toList();
        return doc("title", cut(title, 200), "summary", cut(summary, 2000), "days", result, "tips", tips);
    }

    private Document activity(Document activity, Document context, String previous) {
        if (!(activity.get("time") instanceof String time) || !time.matches("([01]\\d|2[0-3]):[0-5]\\d")
            || time.compareTo(previous) < 0 || !(activity.get("name") instanceof String name) || name.isBlank()
            || !(activity.get("description") instanceof String description)
            || !(activity.get("cost") instanceof Number cost) || !between(cost.doubleValue(), 0, 1e9)) {
            throw invalidItinerary();
        }
        String category = string(activity.get("category"));
        if (!CATEGORIES.contains(category)) category = "activities";
        var place = rows(context.get("places")).stream()
            .filter(p -> p.get("id").equals(activity.get("placeId")) && fold(name).contains(fold(p.getString("name"))))
            .findFirst().orElseGet(Document::new);
        var knownIds = rows(context.get("sources")).stream().map(s -> s.get("id")).toList();
        boolean paidCategory = category.equals("activities");
        return doc("time", time, "name", cut(name, 200), "description", cut(description, 1500), "category", category,
            "location", fallback(activity, "location", name, 200), "cost", paidCategory ? Math.round(cost.doubleValue()) : 0,
            "placeId", string(place.get("id")), "sourceIds", list(place.get("sourceIds")).stream().filter(knownIds::contains).toList(),
            "costBasis", paidCategory ? "AI_ESTIMATE" : "BUDGET_TABLE");
    }

    private ApiException invalidItinerary() {
        return new ApiException(422, "INVALID_TRIP", "Dữ liệu lịch trình chưa đúng định dạng.");
    }

    Document budget(Document request, long tickets) {
        return budget(request, tickets, null);
    }

    private Document budget(Document request, long tickets, Document meals) {
        var costs = object(request.get("costSettings"));
        double people = n(request, "people"), days = n(request, "days"), budget = n(request, "budget");
        double nights = Math.max(0, days - 1), rooms = Math.ceil(people / n(costs, "peoplePerRoom"));
        double arrival = n(costs, "arrivalPerPerson") * people;
        double stay = flag(costs, "accommodationIncluded") ? 0 : n(costs, "roomPerNight") * rooms * nights;
        double food = meals == null ? n(costs, "foodPerPersonDay") * people * days
            : n(meals, "menuTotal") + n(meals, "remainingEstimate");
        double transport = n(costs, "localTransportPerDay") * days;
        long activityEstimate = Math.round(n(costs, "activitiesPerPersonDay") * people * days);
        long activities = Math.max(tickets, activityEstimate);
        long reserve = Math.round(budget * n(costs, "reservePercent") / 100);
        double subtotal = arrival + stay + food + transport + activities, total = subtotal + reserve;
        return doc("budget", budget, "total", total, "subtotal", subtotal, "remaining", budget - total,
            "overBudget", total > budget, "breakdown", doc("arrival", arrival, "accommodation", stay, "food", food,
                "transport", transport, "activities", activities, "reserve", reserve),
            "nights", nights, "rooms", rooms, "complete", flag(costs, "arrivalKnown"),
            "activityAllowance", Math.max(0, budget - total + activities), "perPerson", Math.round(total / people),
            "activityTickets", tickets, "activityEstimate", activityEstimate, "activityBuffer", activities - tickets);
    }

    Document canonical(Document trip, Document extra) {
        return canonical(trip, extra, List.of());
    }

    Document canonical(Document trip, Document extra, List<Document> nearby) {
        if (!(trip.get("request") instanceof Map<?, ?>) || trip.get("itinerary") == null) {
            throw new ApiException(400, "INVALID_TRIP", "Thiếu dữ liệu chuyến đi.");
        }
        var request = request(new Document(object(trip.get("request"))).append("sendEmail", false).append("email", ""));
        validate(request, 422, "INVALID_TRIP");
        var itinerary = itinerary(trip.get("itinerary"), request, nearby);
        var activities = rows(itinerary.get("days")).stream().flatMap(d -> rows(d.get("activities")).stream()).toList();
        long tickets = activities.stream().filter(a -> "activities".equals(a.get("category"))).mapToLong(a -> integer(a, "cost")).sum();
        var meals = mealBudget(itinerary, request);
        var audit = budget(request, tickets, meals);
        if (meals != null) audit.put("mealBudget", meals);
        itinerary.put("totalEstimatedCost", audit.get("total"));
        var costs = object(request.get("costSettings"));
        var warnings = new ArrayList<>(List.of("Bảng ngân sách là dự toán. Giá niêm yết và điều kiện áp dụng, nếu có, hiển thị riêng theo từng địa điểm."));
        if (meals != null && flag(meals, "includesDeliveryPrices")) {
            warnings.add("Một số bữa dùng giá món trên GrabFood. Giá tại quán, phụ phí và món gọi thêm có thể làm thay đổi tổng chi.");
        }
        if (!flag(audit, "complete")) {
            warnings.add(n(costs, "arrivalPerPerson") > 0
                ? "Tiền vé khứ hồi đã được cộng theo mức tạm nhập, nhưng chưa xác nhận đủ chi phí. Hãy kiểm tra lại báo giá."
                : "Chưa nhập hoặc xác nhận vé khứ hồi đến điểm đến. Tổng hiện tại chưa bao gồm khoản này.");
        }
        if (flag(audit, "overBudget")) warnings.add("Tổng dự toán vượt ngân sách. Giảm chi phí hoặc chỉnh lại tour trước khi đặt.");
        if (flag(costs, "accommodationIncluded")) warnings.add("Đã có chỗ ở: không cộng tiền phòng vào ngân sách này.");
        if (activities.stream().anyMatch(a -> "activities".equals(a.get("category")) && list(a.get("sourceIds")).isEmpty())) {
            warnings.add("Một số hoạt động chưa có dữ liệu đối chiếu trong danh mục; cần kiểm tra thêm.");
        }
        if (n(audit, "activityBuffer") > 0) {
            warnings.add("Khoản vé / trải nghiệm gồm " + money(n(audit, "activityBuffer")) + " đ dự trù chưa phân bổ; không phải giá vé đã xác minh.");
        }
        if (n(audit, "activityEstimate") == 0 && tickets == 0) {
            warnings.add("Vé tham quan đang được dự toán 0 đ; cần xác minh hoạt động có thu phí.");
        }
        String destination = request.getString("destination");
        request.remove("email");
        request.remove("sendEmail");
        var context = context(destination);
        StringBuilder narration = new StringBuilder("Xin chào! Mình là An, hướng dẫn viên ảo. ")
            .append(itinerary.get("title")).append(". ").append(itinerary.get("summary"));
        for (var day : rows(itinerary.get("days"))) {
            narration.append(" Ngày ").append(day.get("day")).append(", ").append(day.get("title")).append(". ")
                .append(String.join(", ", rows(day.get("activities")).stream().map(a -> a.getString("name")).toList()));
        }
        narration.append(" Tổng dự toán gồm dự phòng là ").append(money(n(audit, "total"))).append(" đồng.");
        if (!flag(audit, "complete")) narration.append(n(costs, "arrivalPerPerson") > 0
            ? " Tiền vé đến điểm đến là mức tạm nhập, chưa được xác nhận." : " Chưa bao gồm vé đến điểm đến.");
        var result = doc("schemaVersion", 3, "requestId", fallback(trip, "requestId", UUID.randomUUID().toString(), 100),
            "revision", integer(trip, "revision"), "destination", destination, "request", request, "itinerary", itinerary,
            "budgetAudit", audit, "warnings", warnings, "sources", context.get("sources"), "destinationContext", context,
            "packing", List.of("Giấy tờ tùy thân", "Giày đi bộ", "Sạc và pin dự phòng", "Áo mưa / áo khoác"),
            "narration", cut(narration.toString(), 14000), "emailSent", false, "emailStatus", "not_requested",
            "generatedAt", java.time.Instant.now().toString());
        result.putAll(extra);
        return result;
    }

    private Document mealBudget(Document itinerary, Document request) {
        double perDay = n(object(request.get("costSettings")), "foodPerPersonDay") * n(request, "people");
        long menuTotal = 0;
        double remainingEstimate = 0;
        int pricedMeals = 0;
        int totalMeals = 0;
        boolean includesDeliveryPrices = false;
        for (var day : rows(itinerary.get("days"))) {
            var activities = rows(day.get("activities"));
            int slots = Math.max(3, (int) activities.stream().filter(a -> "food".equals(a.get("category"))).count());
            var priced = activities.stream().filter(a -> a.get("mealEstimate") instanceof Document)
                .map(a -> object(a.get("mealEstimate"))).toList();
            totalMeals += slots;
            pricedMeals += priced.size();
            menuTotal += priced.stream().mapToLong(meal -> integer(meal, "total")).sum();
            remainingEstimate += perDay * (slots - priced.size()) / slots;
            includesDeliveryPrices |= priced.stream().anyMatch(meal -> "delivery".equals(meal.get("priceType")));
        }
        return pricedMeals == 0 ? null : doc("menuTotal", menuTotal, "remainingEstimate", Math.round(remainingEstimate),
            "pricedMeals", pricedMeals, "totalMeals", totalMeals, "includesDeliveryPrices", includesDeliveryPrices);
    }

    List<Document> savedRestaurantMenus(Document trip) {
        return rows(object(trip.get("itinerary")).get("days")).stream().flatMap(day -> rows(day.get("activities")).stream())
            .map(activity -> object(activity.get("venue"))).filter(venue -> "delivery".equals(venue.get("priceType")))
            .distinct().toList();
    }

    Document desired(String question, Document base, Document raw) {
        var patch = new Document();
        CHANGES.stream().filter(raw::containsKey).sorted().forEach(key -> patch.put(key, raw.get(key)));
        String q = fold(question);
        inferInteger(patch, "days", q, "(?:doi|thanh|con|tang len|giam con)\\s*(\\d{1,2})\\s*ngay");
        inferInteger(patch, "people", q, "(?:doi|thanh|con|cho)\\s*(\\d{1,2})\\s*nguoi");
        if (!patch.containsKey("budget")) {
            var relative = Pattern.compile("(giam|tang)(?:\\s+ngan sach)?\\s+(\\d+(?:[.,]\\d+)?)\\s*(trieu|tr|nghin|ngan|k)").matcher(q);
            var absolute = Pattern.compile("ngan sach\\s*(?:la|thanh|con)?\\s*(\\d+(?:[.,]\\d+)?)\\s*(trieu|tr|nghin|ngan|k)").matcher(q);
            if (relative.find()) patch.put("budget", n(base, "budget") + (relative.group(1).equals("giam") ? -1 : 1)
                * amount(relative.group(2), relative.group(3)));
            else if (absolute.find()) patch.put("budget", amount(absolute.group(1), absolute.group(2)));
        }
        var target = new Document(base);
        target.putAll(patch);
        var normalized = request(target);
        validate(normalized, 400, "INVALID_CHANGE");
        patch.replaceAll((key, ignored) -> normalized.get(key));
        return patch;
    }

    private void inferInteger(Document patch, String key, String question, String pattern) {
        var match = Pattern.compile(pattern).matcher(question);
        if (!patch.containsKey(key) && match.find()) patch.put(key, Integer.parseInt(match.group(1)));
    }

    private double amount(String value, String unit) {
        return Double.parseDouble(value.replace(',', '.')) * (unit.startsWith("tr") ? 1e6 : 1000);
    }

    Document balance(Document base) {
        var request = request(object(base.get("request")));
        validate(request, 422, "INVALID_TRIP");
        var original = object(base.get("budgetAudit"));
        if (!flag(original, "overBudget")) throw new ApiException(409, "NO_BALANCE_PROPOSAL", "Tour đang trong ngân sách.");
        return fitBudget(base, request, doc("revision", integer(base, "revision") + 1, "tripId", base.get("tripId")),
            409, "NO_BALANCE_PROPOSAL");
    }

    void checkGenerationBudget(Document request) {
        requireAffordable(request, 422, "BUDGET_INSUFFICIENT");
    }

    Document generatedTrip(Document response, Document request, String tripId) {
        return generatedTrip(response, request, tripId, List.of());
    }

    Document generatedTrip(Document response, Document request, String tripId, List<Document> nearby) {
        var identity = doc("tripId", tripId, "revision", 0);
        var trip = canonical(response.append("request", request), identity, nearby);
        if (!flag(object(trip.get("budgetAudit")), "overBudget")) return trip;
        identity.put("requestId", trip.get("requestId"));
        return fitBudget(trip, request, identity, 422, "BUDGET_INSUFFICIENT");
    }

    private Document requireAffordable(Document request, int status, String code) {
        return requireAffordable(request, null, status, code);
    }

    private Document requireAffordable(Document request, Document meals, int status, String code) {
        var minimum = budget(request, 0, meals);
        if (flag(minimum, "overBudget")) throw new ApiException(status, code,
            "Các khoản đã nhập và dự phòng cần ít nhất " + money(n(minimum, "total"))
                + " đ, thiếu " + money(-n(minimum, "remaining")) + " đ. Hãy điều chỉnh dự toán hoặc ngân sách.");
        return minimum;
    }

    private Document fitBudget(Document base, Document request, Document identity, int status, String code) {
        var meals = object(base.get("budgetAudit")).get("mealBudget");
        long allowance = (long) n(requireAffordable(request, meals == null ? null : object(meals), status, code), "activityAllowance");
        var nearby = savedRestaurantMenus(base);
        var itinerary = itinerary(base.get("itinerary"), request, nearby);
        var days = rows(itinerary.get("days"));
        itinerary.put("days", days);
        var paid = new ArrayList<Document>();
        var activityDay = new IdentityHashMap<Document, Document>();
        for (var day : days) {
            var activities = rows(day.get("activities"));
            day.put("activities", activities);
            for (var activity : activities) {
                if ("activities".equals(activity.get("category")) && integer(activity, "cost") > 0) {
                    paid.add(activity);
                    activityDay.put(activity, day);
                }
            }
        }
        paid.sort(Comparator.comparingLong(a -> integer(a, "cost")));
        long tickets = paid.stream().mapToLong(a -> integer(a, "cost")).sum();
        int changes = 0;
        while (tickets > allowance && !paid.isEmpty()) {
            long excess = tickets - allowance;
            var activity = paid.stream().filter(a -> integer(a, "cost") >= excess).findFirst()
                .orElse(paid.get(paid.size() - 1));
            paid.remove(activity);
            tickets -= integer(activity, "cost");
            var day = activityDay.get(activity);
            day.put("title", "Lịch trình ngày " + day.get("day"));
            activity.putAll(doc("name", "Thời gian tự do / nghỉ ngơi", "description",
                "Thay hoạt động trả phí “" + activity.get("name") + "” bằng thời gian tự do. Kiểm tra chi phí nếu chọn hoạt động khác.",
                "cost", 0, "location", "Chỗ lưu trú / địa điểm nghỉ phù hợp", "placeId", ""));
            changes++;
        }
        itinerary.put("summary", "Lịch trình " + integer(request, "days") + " ngày tại " + request.getString("destination")
            + " đã điều chỉnh để phù hợp với ngân sách.");
        var proposal = canonical(doc("request", request, "itinerary", itinerary), identity, nearby);
        if (flag(object(proposal.get("budgetAudit")), "overBudget")) throw new ApiException(status, code,
            "Chưa thể tạo lịch trình trong ngân sách đã nhập.");
        var allWarnings = new ArrayList<Object>(list(proposal.get("warnings")));
        allWarnings.add("Đã thay " + changes + " hoạt động trả phí bằng thời gian tự do để phù hợp với ngân sách.");
        proposal.put("warnings", allWarnings);
        return proposal;
    }

    private String money(double value) {
        return NumberFormat.getNumberInstance(Locale.forLanguageTag("vi-VN")).format(value);
    }
}
