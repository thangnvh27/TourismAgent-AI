package vn.vietjourney;

import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

import static vn.vietjourney.Data.*;

@Component
final class RestaurantMenus {
    private static final Logger log = LoggerFactory.getLogger(RestaurantMenus.class);
    // Search around the visitor areas represented by the destination catalog.
    private static final Map<String, String> CENTERS = Map.ofEntries(
        Map.entry("Đà Nẵng", "16.064,108.245"), Map.entry("Ninh Bình", "20.216,105.937"),
        Map.entry("Đà Lạt", "11.941,108.438"), Map.entry("Phú Quốc", "10.216,103.961"),
        Map.entry("Hạ Long", "20.956,107.052"), Map.entry("Hội An", "15.878,108.328"),
        Map.entry("Hà Nội", "21.034,105.850"), Map.entry("TP. Hồ Chí Minh", "10.774,106.698"),
        Map.entry("Huế", "16.469,107.592"), Map.entry("Hải Phòng", "20.725,107.050"),
        Map.entry("Lào Cai", "22.336,103.844"), Map.entry("Tuyên Quang", "23.278,105.363"),
        Map.entry("Cao Bằng", "22.855,106.719"), Map.entry("Thanh Hóa", "20.469,105.163"),
        Map.entry("Khánh Hòa", "12.244,109.192"), Map.entry("Gia Lai", "13.773,109.230"),
        Map.entry("Quảng Trị", "17.603,106.309"), Map.entry("Phú Thọ", "20.649,105.074"),
        Map.entry("Đắk Lắk", "12.678,108.047"), Map.entry("Tây Ninh", "11.343,106.120"),
        Map.entry("Cần Thơ", "10.032,105.788"));
    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    private static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final String API = "https://api.api.sh/grabfood/v1/";
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();
    private final String key;

    RestaurantMenus(Environment env) {
        key = env.getProperty("APISH_MENU_KEY", "").strip();
    }

    Lookup nearby(String city) {
        String center = CENTERS.get(city);
        if (key.isEmpty()) return new Lookup(List.of(), "not_configured");
        if (center == null) return new Lookup(List.of(), "no_results");
        return cache.compute(city, (name, saved) -> {
            if (saved != null && saved.expires().isAfter(Instant.now())) return saved;
            var result = fetchNearby(center);
            log.info("Restaurant menu lookup for {}: {} ({} venues)", city, result.status(), result.venues().size());
            return new Cached(result, Instant.now().plus(Duration.ofMinutes(result.venues().isEmpty() ? 2 : 30)));
        }).result();
    }

    private Lookup fetchNearby(String center) {
        var coordinates = center.split(",");
        String geo = "country=VN&latitude=" + coordinates[0] + "&longitude=" + coordinates[1] + "&raw=0";
        var search = fetch("search?" + geo + "&fields=restaurants.id,restaurants.distance_km,restaurants.business_type").join();
        if (search == null) return new Lookup(List.of(), "unavailable");
        var candidates = rows(search.get("restaurants"));
        var requests = candidates.stream()
            .filter(candidate -> "FOOD".equals(candidate.getOrDefault("business_type", "FOOD"))
                && candidate.get("distance_km") instanceof Number distance && TourRules.between(distance.doubleValue(), 0, 5))
            .map(candidate -> string(candidate.get("id"))).filter(id -> id.matches("[a-zA-Z0-9-]{1,80}"))
            .distinct().limit(4)
            .map(id -> fetch("restaurant?" + geo + "&id=" + id + "&fields=id,name,address,currency,url,latitude,longitude,menu,fetched_at")
                .thenApply(data -> {
                    if (data == null) return new Lookup(List.of(), "unavailable");
                    var match = venue(id, data);
                    return match == null ? new Lookup(List.of(), "no_results") : new Lookup(List.of(match), "available");
                })).toList();
        var results = requests.stream().map(CompletableFuture::join).toList();
        var venues = results.stream().flatMap(result -> result.venues().stream()).toList();
        if (!venues.isEmpty()) return new Lookup(venues, "available");
        boolean unavailable = results.stream().anyMatch(result -> "unavailable".equals(result.status()));
        return new Lookup(List.of(), unavailable ? "unavailable" : "no_results");
    }

    private CompletableFuture<Document> fetch(String path) {
        var request = HttpRequest.newBuilder(URI.create(API + path)).timeout(TIMEOUT)
            .header("X-API-Key", key).GET().build();
        return http.sendAsync(request, HttpResponse.BodyHandlers.ofString())
            .thenApply(response -> {
                if (response.statusCode() == 200 && response.body().length() <= 2_000_000) return Document.parse(response.body());
                if (response.statusCode() == 404) return new Document();
                log.warn("Restaurant menu provider returned HTTP {}", response.statusCode());
                return null;
            }).exceptionally(error -> {
                log.warn("Restaurant menu lookup failed ({})", error.getCause() == null ? error.getClass().getSimpleName()
                    : error.getCause().getClass().getSimpleName());
                return null;
            });
    }

    static Document venue(String id, Document data) {
        var name = text(data.get("name"), 120);
        var address = text(object(data.get("address")).get("full"), 180);
        var url = string(data.get("url"));
        var lat = data.get("latitude");
        var lng = data.get("longitude");
        if (!id.matches("[a-zA-Z0-9-]{1,80}") || !id.equals(data.get("id")) || !"VND".equals(data.get("currency"))
            || name.isBlank() || address.isBlank() || name.length() + address.length() > 195
            || !url.matches("https://food\\.grab\\.com/vn/(?:vi|en)/restaurant/[^?#]+/" + id + "(?:\\?[^#]*)?")
            || !(lat instanceof Number latitude) || !(lng instanceof Number longitude)
            || !TourRules.between(latitude.doubleValue(), 8, 24) || !TourRules.between(longitude.doubleValue(), 102, 110)) return null;
        String checked = LocalDate.now(VIETNAM).toString();
        try {
            checked = Instant.parse(string(data.get("fetched_at"))).atZone(VIETNAM).toLocalDate().toString();
        } catch (java.time.format.DateTimeParseException ignored) {
            // Use the lookup date when the response does not include a timestamp.
        }
        String checkedAt = checked;
        var items = rows(data.get("menu")).stream().filter(section -> flag(section, "available"))
            .flatMap(section -> rows(section.get("items")).stream())
            .filter(item -> flag(item, "available") && "VND".equals(item.getOrDefault("currency", data.get("currency")))
                && item.get("price") instanceof Number price && TourRules.whole(price.doubleValue(), 1, 10_000_000))
            .toList();
        var mealAmounts = items.stream().filter(item -> mainDish(item.getString("name")))
            .mapToLong(item -> integer(item, "price")).sorted().toArray();
        // Some Vietnamese GrabFood responses are divided by 100 by the menu API.
        // Compare the scale of the main dishes together so add-ons cannot trigger a conversion.
        boolean scaled = mealAmounts.length >= 3 && mealAmounts[mealAmounts.length / 2] >= 100
            && mealAmounts[mealAmounts.length - 1] < 5_000;
        var prices = items.stream().map(item -> {
                var dish = text(item.get("name"), 120);
                boolean main = mainDish(dish) && rows(item.get("option_groups")).stream()
                    .allMatch(group -> group.get("min") instanceof Number min && min.doubleValue() == 0);
                long amount = integer(item, "price") * (scaled ? 100 : 1);
                return doc("label", dish, "amount", amount, "unit", "phần", "sourceUrl", url,
                    "checkedAt", checkedAt, "main", main);
            }).filter(price -> !price.getString("label").isBlank() && integer(price, "amount") >= 1_000)
            .sorted(java.util.Comparator.comparing((Document price) -> flag(price, "main")).reversed())
            .distinct().limit(24).toList();
        if (prices.isEmpty()) return null;
        return doc("id", "grab-" + id, "name", name, "address", address, "category", "food",
            "sourceUrl", url, "latitude", lat, "longitude", lng, "prices", prices, "priceType", "delivery",
            "priceNote", "Giá món trên GrabFood tại thời điểm tra cứu. Giá tại quán có thể khác. Chưa gồm phí giao hàng, phụ thu và món thêm.");
    }

    private static boolean mainDish(String name) {
        String dish = fold(string(name));
        if (dish.matches("^(extra|add on|them)\\b.*") || dish.matches("^(com trang|plain rice|steamed rice)$")) return false;
        return dish.matches("^(com|bun|pho|mi|my|hu tieu|cao lau|mien|banh mi|chao) .+")
            || dish.matches(".*\\b(rice|noodles?|porridge)\\b.*") && !dish.matches(".*\\b(rice paper|rice crackers?)\\b.*");
    }

    record Lookup(List<Document> venues, String status) {}
    private record Cached(Lookup result, Instant expires) {}
}
