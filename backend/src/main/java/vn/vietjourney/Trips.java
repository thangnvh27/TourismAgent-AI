package vn.vietjourney;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.time.format.DateTimeFormatterBuilder;
import java.util.*;
import java.util.concurrent.*;

import static com.mongodb.client.model.Filters.*;
import static com.mongodb.client.model.Sorts.*;
import static vn.vietjourney.Data.*;

@Service
final class Trips {
    private static final Logger log = LoggerFactory.getLogger(Trips.class);
    private static final java.time.format.DateTimeFormatter TIMESTAMP = new DateTimeFormatterBuilder().appendInstant(3).toFormatter();
    private final MongoStore store;
    private final TourRules rules;
    private final N8nClient n8n;
    private final RestaurantMenus restaurantMenus;
    private final TripMail tripMail;
    private final ObjectMapper mapper;
    private final int dailyGenerateLimit;
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(100));
    private final Set<String> enqueued = ConcurrentHashMap.newKeySet();

    Trips(MongoStore store, TourRules rules, N8nClient n8n, RestaurantMenus restaurantMenus, TripMail tripMail, ObjectMapper mapper,
          @Value("${DAILY_GENERATE_LIMIT:20}") int dailyGenerateLimit) {
        this.store = store;
        this.rules = rules;
        this.n8n = n8n;
        this.restaurantMenus = restaurantMenus;
        this.tripMail = tripMail;
        this.mapper = mapper;
        this.dailyGenerateLimit = Math.max(1, dailyGenerateLimit);
    }

    static ApiException failure(int status, String code, String message) {
        return new ApiException(status, code, message);
    }

    private static String stamp() {
        return TIMESTAMP.format(Instant.now());
    }

    private static String inMinutes(long minutes) {
        return TIMESTAMP.format(Instant.now().plus(minutes, ChronoUnit.MINUTES));
    }

    private byte[] json(Object value) {
        try {
            return mapper.writeValueAsBytes(value);
        } catch (JsonProcessingException e) {
            throw failure(400, "INVALID_JSON", "JSON không hợp lệ.");
        }
    }

    private String hash(Object value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json(value)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private Document sized(Document value) {
        if (json(value).length > 256 * 1024) throw failure(413, "DOCUMENT_TOO_LARGE", "Dữ liệu quá lớn để lưu. Rút ngắn lịch trình.");
        return value;
    }

    private static String id(String value) {
        if (!value.matches("[a-zA-Z0-9_-]{1,100}")) throw failure(400, "INVALID_ID", "Mã dữ liệu không hợp lệ.");
        return value;
    }

    private static void key(String value) {
        if (value == null || !value.matches("[a-zA-Z0-9_-]{8,100}")) {
            throw failure(400, "IDEMPOTENCY_REQUIRED", "Thiếu khóa chống trùng hợp lệ.");
        }
    }

    private static String path(String tripId) {
        return "trips/" + id(tripId);
    }

    private static String usage(String uid) {
        return "users/" + uid + "/usage/" + stamp().substring(0, 10);
    }

    private static Document owned(MongoStore.Transaction tx, String uid, String tripId) {
        var meta = tx.get(path(tripId));
        if (meta == null || !uid.equals(meta.get("ownerId")) || "deleting".equals(meta.get("status"))) {
            throw failure(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi của bạn.");
        }
        return meta;
    }

    private static void revision(Document trip, Object expected) {
        if (!(expected instanceof Number) || !same(trip.get("revision"), expected)) {
            throw failure(409, "REVISION_CONFLICT", "Tour đã thay đổi. Tải bản mới và thử lại.");
        }
    }

    private static Document meta(String uid, Document trip, Document extra) {
        var request = object(trip.get("request"));
        var meta = doc("ownerId", uid, "requestId", trip.get("requestId"), "title", object(trip.get("itinerary")).get("title"),
            "destination", trip.get("destination"), "startDate", request.get("startDate"), "days", request.get("days"),
            "people", request.get("people"), "budget", request.get("budget"), "estimatedCost", object(trip.get("budgetAudit")).get("total"),
            "revision", trip.get("revision"), "status", "ready", "updatedAt", stamp());
        meta.putAll(extra);
        return meta;
    }

    private void saveTrip(MongoStore.Transaction tx, String tripId, Document trip, Document metadata) {
        tx.set(path(tripId), metadata);
        tx.saveItinerary(tripId, trip, metadata);
    }

    Document trip(String uid, String tripId) {
        return store.transaction(tx -> {
            var meta = owned(tx, uid, tripId);
            var trip = tx.itinerary(tripId);
            if (trip == null) throw failure(503, "TRIP_STATE_MISSING", "Chuyến đi chưa sẵn sàng.");
            return trip.append("tripId", tripId).append("revision", meta.get("revision"))
                .append("canUndo", flag(meta, "canUndo")).append("origin", meta.get("origin"));
        });
    }

    Document listing(String uid, String cursor) {
        Bson filter = and(eq("data.ownerId", uid), ne("data.status", "deleting"));
        if (cursor != null && !cursor.isEmpty()) {
            try {
                if (cursor.length() > 512) throw new IllegalArgumentException();
                var from = Document.parse(new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8));
                var value = from.getString("value");
                var path = path(from.getString("id"));
                if (value == null) throw new IllegalArgumentException();
                filter = and(filter, or(lt("data.updatedAt", value), and(eq("data.updatedAt", value), lt("_id", path))));
            } catch (RuntimeException e) {
                throw failure(400, "INVALID_CURSOR", "Con trỏ danh sách không hợp lệ.");
            }
        }
        var rows = store.query("trips", filter, descending("data.updatedAt", "_id"), 21);
        String next = null;
        if (rows.size() > 20) {
            var last = rows.get(19);
            next = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(json(doc("value", MongoStore.data(last).get("updatedAt"), "id", MongoStore.id(last))));
        }
        return doc("ok", true, "trips", rows.stream().limit(20)
            .map(row -> MongoStore.data(row).append("id", MongoStore.id(row))).toList(), "nextCursor", next);
    }

    private Document messagesFor(String tripId, int limit) {
        var rows = store.query(path(tripId) + "/messages", new Document(), descending("data.createdAt", "_id"), limit);
        Collections.reverse(rows);
        return doc("messages", rows.stream().map(MongoStore::data).filter(m -> m.get("text") instanceof String
            && Set.of("user", "assistant").contains(string(m.get("role"))))
            .map(m -> doc("role", m.get("role"), "text", cut(m.getString("text"), 4000), "createdAt", m.get("createdAt"))).toList());
    }

    Document messages(String uid, String tripId) {
        trip(uid, tripId);
        return messagesFor(tripId, 40).append("ok", true);
    }

    Document importTrip(String uid, Object raw, String requestKey) {
        key(requestKey);
        var value = sized(rules.canonical(object(raw), doc("revision", 0)));
        String tripId = "trip-" + hash(List.of(uid, requestKey)).substring(0, 32);
        String importHash = hash(List.of(value.get("request"), value.get("itinerary")));
        String quota = usage(uid);
        store.transaction(tx -> {
            var existing = tx.get(path(tripId));
            if (existing != null) {
                owned(tx, uid, tripId);
                if (!importHash.equals(existing.get("importHash"))) {
                    var original = object(tx.itinerary(tripId));
                    if (!same(value.get("request"), original.get("request")) || !same(value.get("itinerary"), original.get("itinerary"))) {
                        throw failure(409, "IDEMPOTENCY_CONFLICT", "Khóa nhập tour đã dùng cho tour khác.");
                    }
                }
                return null;
            }
            increment(tx, quota, "import", 5);
            var metadata = meta(uid, value, doc("createdAt", stamp(), "origin", "imported", "canUndo", false, "importHash", importHash));
            saveTrip(tx, tripId, value.append("tripId", tripId).append("imported", true), metadata);
            return null;
        });
        return trip(uid, tripId);
    }

    private void increment(MongoStore.Transaction tx, String quota, String type, int max) {
        var count = object(tx.get(quota));
        if (integer(count, type) >= max) throw failure(429, "DAILY_LIMIT", "Đã đạt giới hạn sử dụng hôm nay.");
        count.putIfAbsent("createdAt", stamp());
        tx.set(quota, count.append(type, integer(count, type) + 1).append("updatedAt", stamp()));
    }

    Document start(String uid, String operation, Document request, String requestKey) {
        key(requestKey);
        sized(request);
        String id = hash(List.of(uid, operation, requestKey)), path = "jobs/" + id, digest = hash(request);
        String tripId = operation.equals("generate") ? "trip-" + id.substring(0, 32) : id(string(request.get("tripId")));
        String quota = usage(uid);
        var job = store.transaction(tx -> {
            var existing = tx.get(path);
            if (existing != null) {
                if (!uid.equals(existing.get("ownerId")) || !operation.equals(existing.get("operation"))
                    || !digest.equals(existing.get("requestHash"))) {
                    throw failure(409, "IDEMPOTENCY_CONFLICT", "Khóa đã dùng cho nội dung khác.");
                }
                return existing;
            }
            if (operation.equals("generate")) {
                generationRequest(request);
            } else {
                owned(tx, uid, tripId);
                tx.touch(path(tripId));
            }
            increment(tx, quota, operation, operation.equals("generate") ? dailyGenerateLimit : 20);
            var next = doc("ownerId", uid, "operation", operation, "tripId", tripId, "requestHash", digest,
                "request", request, "requestRetained", true, "state", "queued", "createdAt", stamp(), "updatedAt", stamp());
            tx.set(path, next);
            return next;
        });
        if ("queued".equals(job.get("state"))) enqueue(id);
        return doc("ok", true, "status", 202, "jobId", id, "state", job.get("state"));
    }

    private void enqueue(String jobId) {
        if (!enqueued.add(jobId)) return;
        try {
            workers.execute(() -> {
                try {
                    runJob(jobId);
                } catch (RuntimeException e) {
                    log.warn("Could not update job {}", jobId);
                } finally {
                    enqueued.remove(jobId);
                }
            });
        } catch (RejectedExecutionException e) {
            enqueued.remove(jobId);
        }
    }

    private void runJob(String jobId) {
        String path = "jobs/" + jobId;
        var job = store.transaction(tx -> {
            var current = tx.get(path);
            if (current == null || !"queued".equals(current.get("state"))) return null;
            tx.set(path, current.append("state", "running").append("leaseUntil", inMinutes(5)).append("updatedAt", stamp()));
            return current;
        });
        if (job == null) return;
        String uid = job.getString("ownerId");
        var request = object(job.get("request"));
        try {
            if ("generate".equals(job.get("operation"))) generate(uid, request, job.getString("tripId"), path);
            else guide(uid, request, jobId, path);
        } catch (RuntimeException e) {
            var error = e instanceof ApiException api ? api
                : new ApiException(503, "SERVICE_UNAVAILABLE", "Chưa xác nhận được kết quả. Kiểm tra execution n8n.", true);
            store.transaction(tx -> {
                var latest = tx.get(path);
                if (latest != null && "running".equals(latest.get("state"))) {
                    tx.set(path, latest.append("state", error.uncertain ? "unknown" : "failed").append("updatedAt", stamp())
                        .append("error", doc("status", error.status, "code", error.code, "message", error.getMessage())));
                }
                return null;
            });
        }
    }

    private void complete(MongoStore.Transaction tx, String path, Document job, Document result) {
        tx.set(path, job.append("request", new Document()).append("requestRetained", false)
            .append("state", "succeeded").append("result", result).append("updatedAt", stamp()));
    }

    private Document generationRequest(Document input) {
        var request = rules.request(new Document(input).append("sendEmail", false).append("email", ""));
        rules.validate(request, 400, "INVALID_INPUT");
        rules.checkGenerationBudget(request);
        return request;
    }

    private void generate(String uid, Document input, String tripId, String jobPath) {
        var request = generationRequest(input);
        String city = request.getString("destination");
        var menuLookup = restaurantMenus.nearby(city);
        var menus = menuLookup.venues();
        var payload = new Document(request).append("placeOptions", rules.venueOptions(city, menus));
        payload.remove("email");
        payload.remove("sendEmail");
        var response = n8n.call("trip", payload);
        var trip = sized(rules.generatedTrip(response, request, tripId, menus).append("menuLookup", menuLookup.status()));
        store.transaction(tx -> {
            var job = tx.get(jobPath);
            if (!"running".equals(job.get("state"))) return null;
            var existing = tx.get(path(tripId));
            if (existing == null) {
                saveTrip(tx, tripId, trip, meta(uid, trip, doc("createdAt", stamp(), "origin", "ai", "canUndo", false)));
            } else if (!uid.equals(existing.get("ownerId"))) {
                throw failure(409, "TRIP_CONFLICT", "Mã tour đã được sử dụng.");
            }
            complete(tx, jobPath, job, doc("kind", "trip", "tripId", tripId, "emailRequested", flag(input, "sendEmail")));
            return null;
        });
    }

    private void guide(String uid, Document input, String jobId, String jobPath) {
        String tripId = input.getString("tripId");
        var base = trip(uid, tripId);
        boolean edit = "edit".equals(input.get("mode"));
        String question = string(input.get("question")).strip();
        if (question.isEmpty() || question.length() > 1000) throw failure(400, "INVALID_QUESTION", "Câu hỏi cần 1–1000 ký tự.");
        var baseRequest = object(base.get("request"));
        var desired = edit ? rules.desired(question, baseRequest, object(input.get("desiredChanges"))) : new Document();
        var history = rows(messagesFor(tripId, 6).get("messages")).stream()
            .map(m -> doc("role", m.get("role"), "content", m.get("text"))).toList();
        String changes = desired.isEmpty() ? "" : "\nCác giá trị mới người dùng yêu cầu: " + new String(json(desired), StandardCharsets.UTF_8);
        String style = question.toLowerCase(Locale.ROOT).matches("(?s).*(chi tiết|đầy đủ|phân tích kỹ).*") ? ""
            : "\nPhần answer: tối đa 80 từ, 2–3 ý ngắn; không chào lại. Giữ proposal đầy đủ nếu chỉnh tour.";
        var audit = object(base.get("budgetAudit"));
        String currentBudget = "\nDự toán đã lưu (VND): tổng " + integer(audit, "total") + ", còn lại " + integer(audit, "remaining")
            + ", ăn uống " + integer(object(audit.get("breakdown")), "food") + ". Dùng số này khi hỏi về chi phí hiện tại.";
        String city = base.getString("destination");
        var reply = n8n.call("guide", doc("mode", edit ? "edit" : "ask", "question",
            cut(question, 1000 - style.length() - changes.length() - currentBudget.length()) + changes + currentBudget + style,
            "itinerary", base.get("itinerary"), "request", baseRequest, "destination", city,
            "revision", base.get("revision"), "history", history));
        if (!(reply.get("answer") instanceof String received) || received.isBlank()) {
            throw failure(502, "INVALID_ANSWER", "AI chưa trả lời hợp lệ.");
        }
        String answer = cut(received, 4000);
        var sources = rows(rules.context(city).get("sources")).stream()
            .filter(s -> rows(reply.get("sources")).stream().anyMatch(candidate -> s.get("id").equals(candidate.get("id")))).toList();
        var candidate = edit ? guideCandidate(reply, base, baseRequest, desired) : null;
        String proposalId = "proposal-" + jobId.substring(0, 32);
        store.transaction(tx -> {
            var job = tx.get(jobPath);
            if (!"running".equals(job.get("state"))) return null;
            var meta = owned(tx, uid, tripId);
            revision(meta, base.get("revision"));
            tx.touch(path(tripId));
            var result = doc("kind", "guide", "tripId", tripId, "answer", answer, "sources", sources);
            if (candidate != null) {
                saveProposal(tx, uid, tripId, proposalId, base, candidate);
                result.append("proposalId", proposalId).append("expectedRevision", base.get("revision"));
            }
            String messageStamp = stamp();
            String messages = path(tripId) + "/messages/" + jobId;
            tx.set(messages + "-0", doc("role", "user", "text", question, "createdAt", messageStamp));
            tx.set(messages + "-1", doc("role", "assistant", "text", answer, "createdAt", messageStamp));
            complete(tx, jobPath, job, result);
            return null;
        });
    }

    private Document guideCandidate(Document reply, Document base, Document request, Document desired) {
        var raw = object(reply.get("proposal"));
        if (raw.get("request") instanceof Map<?, ?>) {
            var rawRequest = object(raw.get("request"));
            var costs = object(rawRequest.get("costSettings"));
            costs.put("activitiesPerPersonDay", object(request.get("costSettings")).getOrDefault("activitiesPerPersonDay", 0));
            raw.put("request", rawRequest.append("costSettings", costs));
        }
        var menus = same(object(raw.get("request")).get("destination"), request.get("destination"))
            ? rules.savedRestaurantMenus(base) : List.<Document>of();
        var proposal = rules.canonical(raw, doc("tripId", base.get("tripId"), "revision", integer(base, "revision") + 1), menus);
        if (base.containsKey("menuLookup")) proposal.put("menuLookup", base.get("menuLookup"));
        var target = object(proposal.get("request"));
        var baseline = rules.request(request);
        baseline.remove("email");
        baseline.remove("sendEmail");
        for (String key : baseline.keySet()) {
            if (!same(baseline.get(key), target.get(key)) && !same(desired.get(key), target.get(key))) {
                throw failure(422, "UNAUTHORIZED_CHANGE", "AI thay đổi thông tin chưa được yêu cầu: " + key + ".");
            }
        }
        for (String key : desired.keySet()) {
            if (!same(desired.get(key), target.get(key))) throw failure(422, "REQUESTED_CHANGE_MISSING",
                "AI chưa áp dụng đúng giá trị được yêu cầu: " + key + ".");
        }
        return proposal;
    }

    Document job(String uid, String jobId) {
        var job = store.get("jobs/" + id(jobId));
        if (job == null || !uid.equals(job.get("ownerId"))) throw failure(404, "JOB_NOT_FOUND", "Không tìm thấy công việc.");
        var result = object(job.get("result"));
        var response = doc("ok", true, "jobId", jobId, "state", job.get("state"), "emailRequested", flag(result, "emailRequested"));
        if ("succeeded".equals(job.get("state"))) {
            String tripId = result.getString("tripId");
            if ("trip".equals(result.get("kind"))) response.put("result", trip(uid, tripId));
            else {
                var answer = doc("answer", result.get("answer"), "sources", result.get("sources"));
                if (result.get("proposalId") instanceof String proposalId) {
                    var proposal = object(store.get(path(tripId) + "/proposals/" + id(proposalId)));
                    if (proposal.containsKey("candidate")) answer.putAll(doc("proposal", proposal.get("candidate"),
                        "proposalId", proposalId, "expectedRevision", result.get("expectedRevision"), "expiresAt", proposal.get("expiresAt")));
                }
                response.put("result", answer);
            }
        }
        var error = object(job.get("error"));
        if (!error.isEmpty()) response.putAll(doc("error", error.get("message"), "code", error.get("code"), "status", error.get("status")));
        return response;
    }

    private String saveProposal(MongoStore.Transaction tx, String uid, String tripId, String proposalId, Document base, Document candidate) {
        tx.set(path(tripId) + "/proposals/" + proposalId, sized(doc("ownerId", uid, "baseRevision", base.get("revision"),
            "candidate", candidate, "before", base, "snapshotState", "full", "status", "pending", "expiresAt", inMinutes(30), "createdAt", stamp())));
        return proposalId;
    }

    Document proposal(String uid, String tripId, Document input, boolean balance) {
        Object expected = input.get("expectedRevision");
        var base = trip(uid, tripId);
        revision(base, expected);
        Document candidate;
        if (balance) candidate = rules.balance(base);
        else {
            if (!(input.get("costSettings") instanceof Map<?, ?>)) {
                throw failure(400, "INVALID_COST_SETTINGS", "Dự toán vé không hợp lệ.");
            }
            var settings = object(input.get("costSettings"));
            settings.forEach((key, value) -> {
                boolean valid = switch (key) {
                    case "arrivalKnown" -> value instanceof Boolean;
                    case "arrivalPerPerson", "activitiesPerPersonDay" -> value instanceof Number
                        && TourRules.between(number(value), 0, 1e8);
                    default -> false;
                };
                if (!valid) throw failure(400, "INVALID_COST_SETTINGS", "Chỉ chỉnh vé khứ hồi và dự trù trải nghiệm từ 0 đến 100 triệu đồng.");
            });
            var request = object(base.get("request"));
            var costs = new Document(object(request.get("costSettings")));
            costs.putAll(settings);
            var revised = new Document(base).append("request", new Document(request).append("costSettings", costs));
            candidate = rules.canonical(revised, doc("tripId", tripId, "revision", integer(base, "revision") + 1),
                rules.savedRestaurantMenus(base));
        }
        if (base.containsKey("menuLookup")) candidate.put("menuLookup", base.get("menuLookup"));
        String proposalId = store.transaction(tx -> {
            revision(owned(tx, uid, tripId), expected);
            tx.touch(path(tripId));
            return saveProposal(tx, uid, tripId, "proposal-" + UUID.randomUUID(), base, candidate);
        });
        return doc("proposal", candidate, "proposalId", proposalId, "expectedRevision", expected);
    }

    Document apply(String uid, String tripId, String proposalId, Document input) {
        Object expected = input.get("expectedRevision");
        if (!flag(input, "confirmed") || !(expected instanceof Number) || !TourRules.whole(number(expected), 0, Long.MAX_VALUE)) {
            throw failure(400, "CONFIRMATION_REQUIRED", "Cần xác nhận và phiên bản tour.");
        }
        String proposalPath = path(tripId) + "/proposals/" + id(proposalId);
        var receipt = store.transaction(tx -> {
            var meta = owned(tx, uid, tripId);
            var proposal = tx.get(proposalPath);
            if (proposal == null || !uid.equals(proposal.get("ownerId"))) throw failure(404, "PROPOSAL_NOT_FOUND", "Không tìm thấy đề xuất.");
            if ("applied".equals(proposal.get("status"))) return doc("idempotent", true, "appliedRevision", proposal.get("appliedRevision"));
            if (!"pending".equals(proposal.get("status")) || !Instant.parse(proposal.getString("expiresAt")).isAfter(Instant.now())) {
                throw failure(410, "PROPOSAL_EXPIRED", "Đề xuất đã hết hạn.");
            }
            revision(meta, expected);
            if (!same(proposal.get("baseRevision"), expected)) throw failure(409, "REVISION_CONFLICT", "Tour đã thay đổi.");
            var current = tx.itinerary(tripId);
            var candidate = object(proposal.get("candidate")).append("tripId", tripId).append("revision", integer(meta, "revision") + 1);
            tx.set(path(tripId) + "/versions/previous", current);
            saveTrip(tx, tripId, candidate, meta(uid, candidate, retainedMeta(meta, true)));
            tx.set(proposalPath, proposal.append("status", "applied").append("appliedAt", stamp()).append("appliedRevision", candidate.get("revision")));
            return doc("idempotent", false, "appliedRevision", candidate.get("revision"));
        });
        var result = trip(uid, tripId);
        result.putAll(receipt);
        return result;
    }

    private Document retainedMeta(Document meta, boolean undo) {
        var extra = doc("createdAt", meta.get("createdAt"), "origin", meta.get("origin"), "canUndo", undo);
        if (meta.containsKey("importHash")) extra.put("importHash", meta.get("importHash"));
        return extra;
    }

    Document undo(String uid, String tripId, Object expected) {
        store.transaction(tx -> {
            var meta = owned(tx, uid, tripId);
            revision(meta, expected);
            String backup = path(tripId) + "/versions/previous";
            var previous = tx.get(backup);
            if (!flag(meta, "canUndo") || previous == null) throw failure(409, "NO_PREVIOUS_VERSION", "Không có bản trước để hoàn tác.");
            previous.putAll(doc("tripId", tripId, "revision", integer(meta, "revision") + 1, "emailSent", false, "emailStatus", "not_requested"));
            saveTrip(tx, tripId, previous, meta(uid, previous, retainedMeta(meta, false)));
            tx.delete(backup);
            return null;
        });
        return trip(uid, tripId);
    }

    Document remove(String uid, String tripId) {
        store.transaction(tx -> {
            var meta = tx.get(path(tripId));
            if (meta == null || !uid.equals(meta.get("ownerId"))) throw failure(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến đi của bạn.");
            tx.redactJobs(uid, tripId, stamp());
            tx.deleteItinerary(tripId);
            tx.deleteTree(path(tripId));
            return null;
        });
        return doc("ok", true);
    }

    Document email(String uid, String tripId, Document input, String recipient) {
        if (!tripMail.configured()) throw failure(503, "EMAIL_NOT_CONFIGURED", "Dịch vụ gửi email chưa được cấu hình. Bạn có thể tải lịch trình.");
        if (!TourRules.validEmail(recipient)) throw failure(422, "INVALID_EMAIL", "Email của tài khoản không hợp lệ.");
        Object expected = input.get("expectedRevision");
        if (!(expected instanceof Number) || !TourRules.whole(number(expected), 0, Long.MAX_VALUE)) {
            throw failure(409, "REVISION_CONFLICT", "Tour đã thay đổi.");
        }
        boolean testMode = tripMail.testMode();
        var identity = new ArrayList<Object>(List.of(uid, id(tripId), integer(input, "expectedRevision"), recipient.toLowerCase(Locale.ROOT)));
        if (testMode) identity.add("smtp-test");
        String path = "mailJobs/" + hash(identity);
        String quota = usage(uid);
        var claim = store.transaction(tx -> {
            var meta = owned(tx, uid, tripId);
            var old = tx.get(path);
            if (old != null) return doc("old", old);
            revision(meta, expected);
            var trip = tx.itinerary(tripId);
            if (!"ai".equals(meta.get("origin"))) throw failure(400, "IMPORTED_EMAIL_DISABLED", "Tour nhập chưa được xác minh để gửi email.");
            tx.touch(path(tripId));
            increment(tx, quota, testMode ? "emailTest" : "email", 3);
            tx.set(path, doc("ownerId", uid, "tripId", tripId, "revision", expected, "recipient", recipient,
                "status", "sending", "createdAt", stamp(), "updatedAt", stamp(), "leaseUntil", inMinutes(5)));
            return doc("trip", trip);
        });
        if (claim.containsKey("old")) {
            var status = object(claim.get("old")).getString("status");
            return delivery(status, true, testMode);
        }
        String status = tripMail.send(object(claim.get("trip")), recipient, integer(input, "expectedRevision"));
        store.transaction(tx -> {
            var mail = tx.get(path);
            if (mail == null || !"sending".equals(mail.get("status"))) return null;
            tx.set(path, mail.append("status", status).append("updatedAt", stamp()));
            if ("sent".equals(status)) {
                var meta = tx.get(path(tripId));
                if (meta != null && uid.equals(meta.get("ownerId")) && same(meta.get("revision"), expected)) {
                    var current = tx.itinerary(tripId);
                    if (current != null) {
                        tx.touch(path(tripId));
                        if (!testMode || !flag(current, "emailSent") || flag(current, "emailTestMode")) {
                            tx.saveItinerary(tripId, current.append("emailSent", true).append("emailStatus", "sent")
                                .append("emailTestMode", testMode), meta);
                        }
                    }
                }
            }
            return null;
        });
        return delivery(status, false, testMode);
    }

    private Document delivery(String status, boolean retry, boolean testMode) {
        boolean sent = "sent".equals(status);
        var result = doc("ok", sent, "emailSent", sent, "emailStatus", status, "emailTestMode", testMode);
        if (retry) result.put("idempotent", true);
        if (!sent) {
            boolean failed = "failed".equals(status);
            result.put("code", failed ? "EMAIL_SEND_FAILED" : "EMAIL_DELIVERY_UNCONFIRMED");
            result.put("error", retry ? "Yêu cầu đã ghi nhận. Kiểm tra kết quả trước khi gửi lại."
                : failed ? "Gửi email thất bại. Kiểm tra cấu hình SMTP của backend."
                : "SMTP chưa xác nhận kết quả gửi. Hãy kiểm tra hộp thư trước khi gửi lại.");
        }
        return result;
    }

    @Scheduled(initialDelay = 1000, fixedDelay = 30000)
    void recover() {
        try {
            store.ensureIndexes();
            store.query("jobs", eq("data.state", "queued"), ascending("data.createdAt", "_id"), 100)
                .forEach(row -> enqueue(MongoStore.id(row)));
            recoverExpired("jobs", "state", "running");
            recoverExpired("mailJobs", "status", "sending");
        } catch (RuntimeException e) {
            log.warn("Could not recover queued jobs. Check MongoDB connectivity.");
        }
    }

    private void recoverExpired(String parent, String field, String value) {
        var expired = store.query(parent, and(eq("data." + field, value), lt("data.leaseUntil", stamp())),
            ascending("data.leaseUntil", "_id"), 100);
        for (var row : expired) {
            String path = row.getString("_id");
            store.transaction(tx -> {
                var current = tx.get(path);
                if (current != null && value.equals(current.get(field)) && current.getString("leaseUntil").compareTo(stamp()) < 0) {
                    current.append(field, "unknown").append("updatedAt", stamp());
                    if (field.equals("state")) current.put("error", doc("status", 503, "code", "JOB_INTERRUPTED",
                        "Công việc bị gián đoạn. Kiểm tra execution n8n trước khi thử lại."));
                    tx.set(path, current);
                }
                return null;
            });
        }
    }

    @PreDestroy
    void stop() {
        workers.shutdownNow();
    }
}
