package vn.vietjourney;

import org.bson.Document;
import java.util.*;
import java.text.Normalizer;

final class Data {
    static Document doc(Object... pairs) {
        var result = new Document();
        for (int i = 0; i < pairs.length; i += 2) {
            result.put((String) pairs[i], pairs[i + 1]);
        }
        return result;
    }

    static Document object(Object value) {
        if (value instanceof Document document) return document;
        var result = new Document();
        if (value instanceof Map<?, ?> map) {
            map.forEach((key, item) -> result.put(String.valueOf(key), item));
        }
        return result;
    }

    static List<?> list(Object value) {
        return value instanceof List<?> items ? items : List.of();
    }

    static List<Document> rows(Object value) {
        return list(value).stream().map(Data::object).toList();
    }

    static String string(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    static String text(Object value, int max) {
        return cut(string(value).strip(), max);
    }

    static String cut(String text, int max) {
        return text.substring(0, Math.min(text.length(), Math.max(max, 0)));
    }

    static double number(Object value) {
        if (value == null || string(value).isBlank()) return 0;
        if (value instanceof Boolean flag) return flag ? 1 : 0;
        try {
            return Double.parseDouble(string(value));
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    static double n(Document value, String key) {
        return number(value.get(key));
    }

    static long integer(Document value, String key) {
        return (long) n(value, key);
    }

    static boolean flag(Document value, String key) {
        return Boolean.TRUE.equals(value.get(key));
    }

    static String fold(String value) {
        return Normalizer.normalize(value.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "").replace('đ', 'd');
    }

    static boolean same(Object left, Object right) {
        if (left instanceof Number && right instanceof Number) return number(left) == number(right);
        if (left instanceof Map<?, ?> a && right instanceof Map<?, ?> b) {
            return a.keySet().equals(b.keySet()) && a.keySet().stream().allMatch(key -> same(a.get(key), b.get(key)));
        }
        if (left instanceof List<?> a && right instanceof List<?> b) {
            if (a.size() != b.size()) return false;
            for (int i = 0; i < a.size(); i++) {
                if (!same(a.get(i), b.get(i))) return false;
            }
            return true;
        }
        return Objects.equals(left, right);
    }
}
