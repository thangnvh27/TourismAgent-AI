package vn.vietjourney;

import org.bson.Document;
import org.springframework.web.util.HtmlUtils;

import java.net.URI;
import java.text.NumberFormat;
import java.util.List;
import java.util.Locale;

import static vn.vietjourney.Data.*;

final class TripMailContent {
    private static final List<String> BUDGET_KEYS = List.of("arrival", "accommodation", "food", "transport", "activities", "reserve");
    private static final List<String> BUDGET_LABELS = List.of("Vé khứ hồi", "Lưu trú", "Ăn uống", "Di chuyển tại chỗ", "Vé / trải nghiệm", "Dự phòng");

    record Content(String plain, String html) {}

    static Content render(Document trip, String title, long revision) {
        var request = object(trip.get("request"));
        var itinerary = object(trip.get("itinerary"));
        var audit = object(trip.get("budgetAudit"));
        var breakdown = object(audit.get("breakdown"));
        var format = NumberFormat.getNumberInstance(Locale.forLanguageTag("vi-VN"));
        String summary = string(itinerary.get("summary"));
        String meta = integer(request, "people") + " người · " + integer(request, "days") + " ngày";
        String startDate = string(request.get("startDate"));
        if (!startDate.isBlank()) meta += " · Khởi hành " + startDate;
        String edition = "Vietjourney · Bản " + revision;

        var plain = new StringBuilder().append(edition).append('\n').append(title).append('\n').append(meta).append('\n')
            .append(summary).append("\n\nNGÂN SÁCH CẢ NHÓM\n");
        var html = new StringBuilder("""
            <!doctype html><html lang="vi"><head>
            <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Lịch trình Vietjourney</title></head>
            <body style="margin:0;background:#edf3ef;color:#24362e">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf3ef">
            <tr><td align="center" style="padding:16px 8px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55">
            <tr><td style="padding:24px 18px;background:#174c3c;color:#ffffff">
            """);
        html.append("<p style=\"margin:0 0 8px;font-size:14px;color:#d7eee3\">").append(escape(edition)).append("</p>")
            .append("<h1 style=\"margin:0 0 10px;font-size:28px;line-height:1.25;color:#ffffff\">").append(escape(title)).append("</h1>")
            .append("<p style=\"margin:0;font-size:15px;color:#edf8f1\">").append(escape(meta)).append("</p>")
            .append("</td></tr><tr><td style=\"padding:20px 18px\">");
        if (!summary.isBlank()) html.append("<p style=\"margin:0 0 22px\">").append(paragraph(summary)).append("</p>");

        String total = money(format, n(audit, "total"));
        String budget = money(format, n(audit, "budget"));
        String difference = flag(audit, "overBudget") ? "Vượt ngân sách" : "Còn lại";
        String remaining = money(format, Math.abs(n(audit, "remaining")));
        plain.append("Tổng dự toán gồm dự phòng: ").append(total).append('\n');
        html.append("""
            <h2 style="margin:0 0 10px;color:#174c3c;font-size:21px">Ngân sách cả nhóm</h2>
            <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:15px">
            """);
        budgetRow(html, "Tổng dự toán gồm dự phòng", total, true);
        for (int i = 0; i < BUDGET_KEYS.size(); i++) {
            String amount = money(format, n(breakdown, BUDGET_KEYS.get(i)));
            plain.append(BUDGET_LABELS.get(i)).append(": ").append(amount).append('\n');
            budgetRow(html, BUDGET_LABELS.get(i), amount, false);
        }
        plain.append("Ngân sách: ").append(budget).append(" · ").append(difference).append(": ").append(remaining).append('\n');
        budgetRow(html, "Ngân sách", budget, false);
        budgetRow(html, difference, remaining, true);
        html.append("</table>");

        for (var day : rows(itinerary.get("days"))) {
            String heading = "Ngày " + day.get("day") + " · " + string(day.get("title"));
            plain.append("\n").append(heading).append('\n');
            html.append("<h2 style=\"margin:28px 0 0;padding:10px 12px;background:#e6f2eb;color:#174c3c;font-size:19px\">")
                .append(escape(heading)).append("</h2>");
            for (var activity : rows(day.get("activities"))) appendActivity(plain, html, activity, format);
        }

        var warnings = list(trip.get("warnings"));
        if (!warnings.isEmpty()) {
            plain.append("\nLƯU Ý\n");
            html.append("<h2 style=\"margin:26px 0 8px;color:#174c3c;font-size:19px\">Lưu ý</h2>")
                .append("<ul style=\"margin:0;padding:12px 12px 12px 30px;background:#fbf4e6;font-size:15px\">");
            for (var warning : warnings) {
                plain.append("• ").append(warning).append('\n');
                html.append("<li>").append(escape(string(warning))).append("</li>");
            }
            html.append("</ul>");
        }
        var sources = rows(trip.get("sources"));
        if (!sources.isEmpty()) {
            plain.append("\nNGUỒN THAM KHẢO\n");
            html.append("<h2 style=\"margin:26px 0 8px;color:#174c3c;font-size:19px\">Nguồn tham khảo</h2>")
                .append("<ul style=\"margin:0;padding-left:20px;font-size:15px\">");
            for (var source : sources) {
                String label = string(source.get("title"));
                String url = string(source.get("url"));
                plain.append(label);
                if (webUrl(url)) plain.append(" · ").append(url);
                plain.append('\n');
                html.append("<li>").append(link(label, url)).append("</li>");
            }
            html.append("</ul>");
        }
        html.append("</td></tr></table></td></tr></table></body></html>");
        return new Content(plain.toString(), html.toString());
    }

    private static void budgetRow(StringBuilder html, String label, String amount, boolean highlighted) {
        String style = "padding:8px 6px;border-bottom:1px solid #dce8e0;" + (highlighted ? "background:#edf6ef;font-weight:bold;" : "");
        html.append("<tr><th scope=\"row\" align=\"left\" style=\"").append(style).append(highlighted ? "" : "font-weight:normal;")
            .append("\">").append(escape(label)).append("</th><td align=\"right\" style=\"").append(style)
            .append("white-space:nowrap\">").append(escape(amount)).append("</td></tr>");
    }

    private static void appendActivity(StringBuilder plain, StringBuilder html, Document activity, NumberFormat format) {
        String title = string(activity.get("time")) + " · " + string(activity.get("name"));
        String description = string(activity.get("description"));
        plain.append(title).append('\n').append(description).append('\n');
        html.append("<div style=\"padding:12px 0;border-bottom:1px solid #dce8e0\">")
            .append("<h3 style=\"margin:0 0 4px;font-size:17px;color:#174c3c\">").append(escape(title)).append("</h3>")
            .append("<p style=\"margin:0\">").append(paragraph(description)).append("</p>");
        var venue = object(activity.get("venue"));
        String location = venue.isEmpty() || flag(venue, "suggested") ? string(activity.get("location")) : string(venue.get("address"));
        if (!location.isBlank()) appendDetail(plain, html, "Địa điểm", location);
        var meal = object(activity.get("mealEstimate"));
        if (!meal.isEmpty()) {
            String cost = string(meal.get("label")) + " · " + integer(meal, "quantity") + " × "
                + money(format, n(meal, "amount")) + " = " + money(format, n(meal, "total"));
            appendDetail(plain, html, "Bữa ăn", cost);
            String url = string(meal.get("sourceUrl"));
            if (webUrl(url)) {
                plain.append("Thực đơn: ").append(url).append('\n');
                html.append("<p style=\"margin:4px 0 0;font-size:15px\">").append(link("Xem thực đơn", url)).append("</p>");
            }
        } else if ("activities".equals(activity.get("category")) && n(activity, "cost") > 0) {
            appendDetail(plain, html, "Vé / trải nghiệm cả nhóm", money(format, n(activity, "cost")));
        }
        plain.append('\n');
        html.append("</div>");
    }

    private static void appendDetail(StringBuilder plain, StringBuilder html, String label, String value) {
        plain.append(label).append(": ").append(value).append('\n');
        html.append("<p style=\"margin:4px 0 0;color:#385347;font-size:15px\"><strong>").append(escape(label))
            .append("</strong> · ").append(escape(value)).append("</p>");
    }

    private static String link(String label, String url) {
        if (!webUrl(url)) return escape(label);
        return "<a style=\"color:#17624d;text-decoration:underline\" href=\"" + escape(url) + "\">" + escape(label) + "</a>";
    }

    private static boolean webUrl(String value) {
        try {
            URI uri = URI.create(value);
            return uri.getHost() != null && uri.getUserInfo() == null
                && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static String paragraph(String value) {
        return escape(value).replace("\r\n", "\n").replace("\n", "<br>");
    }

    private static String escape(String value) {
        return HtmlUtils.htmlEscape(value, "UTF-8");
    }

    private static String money(NumberFormat format, double amount) {
        return format.format(amount) + " đ";
    }

    private TripMailContent() {}
}
