package vn.vietjourney;

import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.Set;

import static vn.vietjourney.Data.*;

@Component
final class N8nClient {
    private static final Logger log = LoggerFactory.getLogger(N8nClient.class);
    private static final Set<String> CONFIRMED_AI_ERRORS = Set.of("AI_INVALID_OUTPUT", "AI_OUTPUT_TRUNCATED", "AI_PROVIDER_ERROR");
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    private final Environment env;

    N8nClient(Environment env) {
        this.env = env;
    }

    boolean configured() {
        return endpoint("trip") != null && endpoint("guide") != null;
    }

    private String url(String kind) {
        return env.getProperty(kind.equals("guide") ? "N8N_GUIDE_URL" : "N8N_TRIP_URL", "").strip();
    }

    private URI endpoint(String kind) {
        try {
            var uri = URI.create(url(kind));
            if (uri.getHost() != null && uri.getUserInfo() == null && uri.getFragment() == null
                && ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))) return uri;
        } catch (IllegalArgumentException ignored) {
            // Configuration errors are reported before sending the request.
        }
        return null;
    }

    Document call(String kind, Document payload) {
        var reply = forward(kind, payload);
        if (reply.status >= 400 || reply.data.containsKey("error")) {
            throw new ApiException(reply.status >= 400 ? reply.status : 502,
                string(reply.data.getOrDefault("code", "N8N_FAILED")),
                cut(string(reply.data.getOrDefault("error", "n8n không xử lý được yêu cầu.")), 400));
        }
        return reply.data;
    }

    Reply forward(String kind, Document payload) {
        String url = url(kind);
        if (url.isBlank()) throw new ApiException(503, "N8N_NOT_CONFIGURED", "Chưa cấu hình n8n.");
        URI endpoint = endpoint(kind);
        if (endpoint == null) throw new ApiException(503, "N8N_INVALID_URL", "URL webhook n8n phải là địa chỉ HTTP hoặc HTTPS hợp lệ.");
        try {
            var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(115))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(payload.toJson()));
            // The local n8n HTTP server may leave an h2c upgrade request waiting without running the webhook.
            if ("http".equalsIgnoreCase(endpoint.getScheme())) request.version(HttpClient.Version.HTTP_1_1);
            String secret = env.getProperty("N8N_WEBHOOK_SECRET", "");
            if (!secret.isBlank()) request.header("X-Tourism-Key", secret);
            var result = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
            int status = result.statusCode();
            log.info("n8n {} webhook returned HTTP {}", kind, status);
            if (status == 404) {
                String message = endpoint.getPath().contains("/webhook-test/")
                    ? "Webhook thử n8n chưa lắng nghe. Mở Listen for test event hoặc dùng Production URL."
                    : "Không tìm thấy webhook n8n. Kiểm tra Production URL và trạng thái Publish của workflow.";
                throw new ApiException(404, "N8N_WEBHOOK_NOT_FOUND", message);
            }
            if (status == 401 || status == 403) {
                throw new ApiException(status, "N8N_AUTH_FAILED", "n8n từ chối truy cập. Kiểm tra Header Auth và khóa webhook.");
            }
            boolean gateway = status == 502 || status == 503 || status == 504;
            if (status >= 300 && status < 400) throw gatewayFailure();
            Document data;
            try {
                data = Document.parse(result.body());
            } catch (RuntimeException e) {
                if (gateway) throw gatewayFailure();
                throw new ApiException(502, "N8N_INVALID_RESPONSE",
                    "Phản hồi n8n không hợp lệ. Kiểm tra execution trước khi gửi lại.", true);
            }
            if (gateway && (!(data.get("code") instanceof String code) || !CONFIRMED_AI_ERRORS.contains(code))) {
                throw gatewayFailure();
            }
            if (status >= 400) {
                data.putIfAbsent("error", "n8n trả lỗi HTTP " + status + ". Mở Executions để kiểm tra.");
                data.putIfAbsent("code", "N8N_EXECUTION_ERROR");
            }
            return new Reply(status, data);
        } catch (HttpConnectTimeoutException | ConnectException | UnknownHostException e) {
            log.warn("Could not connect to n8n {} webhook ({})", kind, e.getClass().getSimpleName());
            throw new ApiException(503, "N8N_UNREACHABLE", "Không kết nối được n8n. Kiểm tra dịch vụ n8n đang chạy và địa chỉ webhook.");
        } catch (HttpTimeoutException e) {
            log.warn("n8n {} webhook timed out waiting for a response", kind);
            throw new ApiException(504, "N8N_TIMEOUT", "n8n chưa phản hồi đúng hạn. Kiểm tra Executions trước khi tạo lại.", true);
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            log.warn("n8n {} webhook outcome is unknown ({})", kind, e.getClass().getSimpleName());
            throw new ApiException(503, "N8N_OUTCOME_UNKNOWN",
                "Chưa xác nhận được kết quả từ n8n. Kiểm tra execution trước khi tạo lại.", true);
        }
    }

    private ApiException gatewayFailure() {
        return new ApiException(503, "N8N_GATEWAY_ERROR",
            "Chưa xác nhận được kết quả n8n. Kiểm tra execution trước khi gửi lại.", true);
    }

    record Reply(int status, Document data) {}
}
