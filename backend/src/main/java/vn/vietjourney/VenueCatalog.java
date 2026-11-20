package vn.vietjourney;

import org.bson.Document;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import static vn.vietjourney.Data.*;

final class VenueCatalog {
    private final Document venues;

    VenueCatalog() throws IOException {
        try (var input = new ClassPathResource("venue-details.json").getInputStream()) {
            venues = Document.parse(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    List<Document> promptOptions(String city) {
        return promptOptions(city, List.of());
    }

    List<Document> promptOptions(String city, List<Document> nearby) {
        var options = new ArrayList<>(nearby);
        options.addAll(inCity(city));
        return options.stream().map(venue -> {
            var option = doc("id", venue.get("id"), "name", venue.get("name"),
                "category", venue.get("category"), "address", venue.get("address"));
            if ("food".equals(venue.get("category")) && !list(venue.get("prices")).isEmpty()) {
                var menu = rows(venue.get("prices")).stream().filter(price -> flag(price, "main")).limit(4).map(price ->
                    doc("dish", price.get("label"), "vnd", mealPrice(venue, price), "unit", price.get("unit"))).toList();
                if (!menu.isEmpty()) {
                    option.put("menu", menu);
                    if (venue.containsKey("mealHours")) option.put("mealHours", venue.get("mealHours"));
                }
            }
            return option;
        }).toList();
    }

    void describe(Document activity, String city, String requestedId, boolean suggest, List<Document> nearby) {
        var venues = new ArrayList<>(inCity(city));
        venues.addAll(nearby);
        String category = activity.getString("category");
        var compatible = venues.stream().filter(venue -> category.equals(venue.get("category"))
            || category.equals("transport") && "activities".equals(venue.get("category"))).toList();
        var location = comparable(activity.getString("location"));
        var name = comparable(activity.getString("name"));
        var place = compatible.stream()
            .filter(venue -> !"delivery".equals(venue.get("priceType")) ||
                (location.contains(comparable(venue.getString("name"))) && location.contains(comparable(venue.getString("address")))))
            .filter(venue -> match(venue, location) > 0 || match(venue, name) > 0)
            .max(Comparator.comparingInt((Document venue) -> match(venue, location))
                .thenComparingInt(venue -> match(venue, name))
                .thenComparing(venue -> venue.get("id").equals(requestedId)))
            .orElse(null);
        if (place != null) {
            activity.put("venue", new Document(place));
        } else if (suggest && genericLocation(location, city, category)) {
            compatible.stream().filter(venue -> !"delivery".equals(venue.get("priceType"))).findFirst().ifPresent(venue ->
                activity.put("venue", new Document(venue).append("suggested", true)));
        }
    }

    Document meal(Document activity, long people) {
        if (!"food".equals(activity.get("category"))) return null;
        var venue = object(activity.get("venue"));
        if (flag(venue, "suggested")) return null;
        var hours = object(venue.get("mealHours"));
        String time = activity.getString("time");
        if (!hours.isEmpty() && (time.compareTo(hours.getString("from")) < 0 || time.compareTo(hours.getString("until")) >= 0)) return null;
        String description = activity.getString("description");
        String prefix = "Món gợi ý: ";
        if (!description.startsWith(prefix)) return null;
        var dishName = description.substring(prefix.length()).split("\\.\\s|\\.$", 2)[0].strip();
        var matches = rows(venue.get("prices")).stream()
            .filter(price -> flag(price, "main") && fold(price.getString("label")).equals(fold(dishName))).toList();
        if (matches.size() != 1) return null;
        var price = matches.get(0);
        long amount = mealPrice(venue, price);
        var meal = new Document(price).append("quantity", people).append("amount", amount).append("total", people * amount)
            .append("priceType", venue.getOrDefault("priceType", "restaurant"));
        if (amount != integer(price, "amount")) meal.put("listedAmount", price.get("amount"));
        return meal;
    }

    private static long mealPrice(Document venue, Document price) {
        return Math.round(integer(price, "amount") * number(venue.getOrDefault("mealPriceMultiplier", 1)));
    }

    private List<Document> inCity(String city) {
        return rows(venues.get(city));
    }

    private static int match(Document venue, String text) {
        var names = new ArrayList<Object>(list(venue.get("aliases")));
        names.add(venue.get("name"));
        return names.stream().map(alias -> comparable(string(alias))).filter(alias -> !alias.isEmpty())
            .filter(alias -> (" " + text + " ").contains(" " + alias + " ")).mapToInt(String::length).max().orElse(0);
    }

    private static String comparable(String text) {
        return fold(text).replaceAll("[^a-z0-9]+", " ").strip();
    }

    private static boolean genericLocation(String location, String city, String category) {
        String local = comparable(city);
        if (!local.isBlank() && location.endsWith(" " + local)) {
            location = location.substring(0, location.length() - local.length()).strip();
        }
        return switch (category) {
            case "accommodation" -> location.matches("(khach san|homestay|cho luu tru)( (khu )?(trung tam|dia phuong))?|khu trung tam")
                || location.equals(local);
            case "food" -> location.matches("(nha hang|quan an|quan com|quan mon|quan bun|quan dia phuong)( (khu )?(trung tam|dia phuong|gan day))?")
                || location.equals(local);
            default -> false;
        };
    }
}
