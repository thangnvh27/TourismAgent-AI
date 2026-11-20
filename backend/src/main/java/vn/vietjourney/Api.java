package vn.vietjourney;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static vn.vietjourney.Data.*;

@RestController
@RequestMapping("/api")
final class Api {
    private static final Logger log = LoggerFactory.getLogger(Api.class);
    private static final int BODY_LIMIT = 512 * 1024;
    private final Accounts accounts;
    private final Trips trips;
    private final MongoStore mongo;
    private final N8nClient n8n;
    private final TripMail tripMail;
    private final ObjectMapper mapper;
    private final Map<String, Rate> rates = new ConcurrentHashMap<>();
    private final Map<String, Rate> loginRates = new ConcurrentHashMap<>();

    @Value("${AUTH_COOKIE_SECURE:false}")
    private boolean secureCookies;

    Api(Accounts accounts, Trips trips, MongoStore mongo, N8nClient n8n, TripMail tripMail, ObjectMapper mapper) {
        this.accounts = accounts;
        this.trips = trips;
        this.mongo = mongo;
        this.n8n = n8n;
        this.tripMail = tripMail;
        this.mapper = mapper;
    }

    @ModelAttribute
    void headers(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
    }

    @GetMapping("/config")
    Document config() {
        boolean ready = storageReady();
        boolean emailEnabled = ready && tripMail.configured();
        return doc("configured", ready && n8n.configured(), "backendReady", ready, "authRequired", true,
            "n8nConfigured", n8n.configured(), "emailEnabled", emailEnabled, "emailTestMode", emailEnabled && tripMail.testMode());
    }

    @GetMapping("/health")
    ResponseEntity<Document> health() {
        boolean ready = storageReady();
        return ResponseEntity.status(ready ? 200 : 503)
            .body(doc("ok", ready, "storage", "mongodb"));
    }

    private boolean storageReady() {
        try {
            return mongo.ping();
        } catch (RuntimeException e) {
            return false;
        }
    }

    @PostMapping("/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    Document register(HttpServletRequest req, HttpServletResponse res) throws IOException {
        return signIn(req, res, true);
    }

    @PostMapping("/auth/login")
    Document login(HttpServletRequest req, HttpServletResponse res) throws IOException {
        return signIn(req, res, false);
    }

    private Document signIn(HttpServletRequest req, HttpServletResponse res, boolean register) throws IOException {
        validateOrigin(req);
        rateLimit(req, loginRates, 10);
        var input = body(req);
        var login = register ? accounts.register(input, sessionToken(req)) : accounts.login(input, sessionToken(req));
        setSessionCookie(req, res, login.token(), Accounts.SESSION_DURATION);
        return doc("user", login.user());
    }

    @GetMapping("/auth/session")
    Document session(HttpServletRequest req, HttpServletResponse res) {
        validateOrigin(req);
        rateLimit(req, rates, 120);
        String token = sessionToken(req);
        if (token != null) {
            try {
                return doc("user", accounts.identity(accounts.authenticate(token)));
            } catch (ApiException e) {
                if (e.status != 401) throw e;
                setSessionCookie(req, res, "", Duration.ZERO);
            }
        }
        return doc("user", null);
    }

    @PostMapping("/auth/logout")
    Document logout(HttpServletRequest req, HttpServletResponse res) throws IOException {
        validateOrigin(req);
        rateLimit(req, rates, 120);
        body(req);
        accounts.logout(sessionToken(req));
        setSessionCookie(req, res, "", Duration.ZERO);
        return doc("ok", true);
    }

    private String sessionToken(HttpServletRequest req) {
        var cookies = req.getCookies();
        if (cookies != null) {
            for (Cookie cookie : cookies) {
                if (Accounts.COOKIE.equals(cookie.getName())) return cookie.getValue();
            }
        }
        return null;
    }

    private void setSessionCookie(HttpServletRequest req, HttpServletResponse res, String token, Duration age) {
        var cookie = ResponseCookie.from(Accounts.COOKIE, token).httpOnly(true).secure(secureCookies || req.isSecure())
            .sameSite("Strict").path("/api").maxAge(age).build();
        res.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    @GetMapping("/me")
    Document profile(HttpServletRequest req) {
        return accounts.profile(user(req), null);
    }

    @PatchMapping("/me")
    Document profilePatch(HttpServletRequest req) throws IOException {
        String uid = user(req);
        return accounts.profile(uid, body(req));
    }

    @GetMapping("/trips")
    Document listing(HttpServletRequest req, @RequestParam(required = false) String cursor) {
        return trips.listing(user(req), cursor);
    }

    @PostMapping({"/trip", "/trips"})
    @ResponseStatus(HttpStatus.ACCEPTED)
    Document generate(HttpServletRequest req) throws IOException {
        String uid = user(req);
        return trips.start(uid, "generate", body(req), req.getHeader("Idempotency-Key"));
    }

    @PostMapping("/trips/import")
    Document importTrip(HttpServletRequest req) throws IOException {
        String uid = user(req);
        return trips.importTrip(uid, body(req).get("trip"), req.getHeader("Idempotency-Key"));
    }

    @PostMapping({"/guide", "/trips/{tripId}/guide"})
    @ResponseStatus(HttpStatus.ACCEPTED)
    Document guide(HttpServletRequest req, @PathVariable(required = false) String tripId) throws IOException {
        String uid = user(req);
        var input = body(req);
        var normalized = doc("tripId", tripId == null ? input.get("tripId") : tripId,
            "mode", input.get("mode"), "question", input.get("question"),
            "desiredChanges", object(input.get("desiredChanges")));
        return trips.start(uid, "guide", normalized, req.getHeader("Idempotency-Key"));
    }

    @GetMapping("/jobs/{jobId}")
    Document job(HttpServletRequest req, @PathVariable String jobId) {
        return trips.job(user(req), jobId);
    }

    @GetMapping("/trips/{tripId}")
    Document trip(HttpServletRequest req, @PathVariable String tripId) {
        return trips.trip(user(req), tripId);
    }

    @DeleteMapping("/trips/{tripId}")
    Document remove(HttpServletRequest req, @PathVariable String tripId) {
        return trips.remove(user(req), tripId);
    }

    @GetMapping("/trips/{tripId}/messages")
    Document messages(HttpServletRequest req, @PathVariable String tripId) {
        return trips.messages(user(req), tripId);
    }

    @PostMapping("/trips/{tripId}/undo")
    Document undo(HttpServletRequest req, @PathVariable String tripId) throws IOException {
        String uid = user(req);
        return trips.undo(uid, tripId, body(req).get("expectedRevision"));
    }

    @PostMapping("/trips/{tripId}/budget")
    Document budget(HttpServletRequest req, @PathVariable String tripId) throws IOException {
        String uid = user(req);
        return trips.proposal(uid, tripId, body(req), false);
    }

    @PostMapping("/trips/{tripId}/balance")
    Document balance(HttpServletRequest req, @PathVariable String tripId) throws IOException {
        String uid = user(req);
        return trips.proposal(uid, tripId, body(req), true);
    }

    @PostMapping("/trips/{tripId}/proposals/{proposalId}/approve")
    Document apply(HttpServletRequest req, @PathVariable String tripId, @PathVariable String proposalId) throws IOException {
        String uid = user(req);
        return trips.apply(uid, tripId, proposalId, body(req));
    }

    @PostMapping({"/email", "/trips/{tripId}/email"})
    ResponseEntity<Document> email(HttpServletRequest req, @PathVariable(required = false) String tripId) throws IOException {
        String uid = user(req);
        var input = body(req);
        var receipt = trips.email(uid, tripId == null ? string(input.get("tripId")) : tripId, input,
            accounts.identity(uid).getString("email"));
        return ResponseEntity.status(flag(receipt, "ok") ? 200 : 409).body(receipt);
    }

    private String user(HttpServletRequest req) {
        validateOrigin(req);
        rateLimit(req, rates, 120);
        String uid = accounts.authenticate(sessionToken(req));
        String expected = req.getHeader("X-Vietjourney-User");
        if (expected != null && !uid.equals(expected)) {
            throw new ApiException(401, "AUTH_CHANGED", "Tài khoản đã thay đổi. Vui lòng đăng nhập lại.");
        }
        return uid;
    }

    private void rateLimit(HttpServletRequest req, Map<String, Rate> buckets, int limit) {
        long minute = Instant.now().getEpochSecond() / 60;
        Rate rate = buckets.compute(req.getRemoteAddr(), (address, old) ->
            old == null || old.minute != minute ? new Rate(minute, 1) : new Rate(minute, old.count + 1));
        if (buckets.size() > 256) buckets.entrySet().removeIf(entry -> entry.getValue().minute < minute);
        if (rate.count > limit) throw new ApiException(429, "RATE_LIMIT", "Quá nhiều yêu cầu. Thử lại sau một phút.");
    }

    private void validateOrigin(HttpServletRequest req) {
        String value = req.getHeader(HttpHeaders.ORIGIN);
        if (value == null) return;
        try {
            var origin = URI.create(value);
            String host = req.getHeader(HttpHeaders.HOST);
            if (origin.getHost() != null && origin.getUserInfo() == null && origin.getAuthority().equalsIgnoreCase(host)
                && ("http".equals(origin.getScheme()) || "https".equals(origin.getScheme()))) return;
        } catch (IllegalArgumentException ignored) {
            // Reject malformed origin values.
        }
        throw new ApiException(403, "INVALID_ORIGIN", "Origin không hợp lệ.");
    }

    private Document body(HttpServletRequest req) throws IOException {
        String type = req.getContentType();
        if (type == null || !type.split(";", 2)[0].strip().toLowerCase(Locale.ROOT).equals("application/json")) {
            throw new ApiException(415, "JSON_REQUIRED", "Cần gửi JSON.");
        }
        if (req.getContentLengthLong() > BODY_LIMIT) throw bodyTooLarge();
        var bytes = req.getInputStream().readNBytes(BODY_LIMIT + 1);
        if (bytes.length > BODY_LIMIT) throw bodyTooLarge();
        if (bytes.length == 0) return new Document();
        try {
            var data = mapper.readerFor(Document.class).with(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .readValue(bytes);
            if (data instanceof Document document) return document;
        } catch (IOException ignored) {
            // Return the same error for unsupported JSON shapes.
        }
        throw new ApiException(400, "INVALID_JSON", "JSON không hợp lệ.");
    }

    private ApiException bodyTooLarge() {
        return new ApiException(413, "REQUEST_TOO_LARGE", "Yêu cầu vượt 512 KiB.");
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Document> apiFailure(ApiException e) {
        return ResponseEntity.status(e.status).body(doc("code", e.code, "error", e.getMessage()));
    }

    @ExceptionHandler(RuntimeException.class)
    ResponseEntity<Document> unexpected(RuntimeException e) {
        log.warn("API request failed ({})", e.getClass().getSimpleName());
        return ResponseEntity.status(503)
            .body(doc("code", "SERVICE_UNAVAILABLE", "error", "Dịch vụ tạm thời không khả dụng."));
    }

    private record Rate(long minute, int count) {}
}
