package vn.vietjourney;

import com.mongodb.ErrorCategory;
import com.mongodb.MongoWriteException;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.IndexOptions;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

import static com.mongodb.client.model.Filters.*;
import static com.mongodb.client.model.Indexes.ascending;
import static com.mongodb.client.model.Updates.*;
import static vn.vietjourney.Data.*;

@Service
class Accounts {
    static final String COOKIE = "vietjourney_session";
    static final Duration SESSION_DURATION = Duration.ofDays(7);
    private static final int PASSWORD_ITERATIONS = 600_000;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder BASE64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODER = Base64.getUrlDecoder();
    private final MongoTemplate mongo;
    private final MongoClient client;
    private volatile boolean indexed;

    Accounts(MongoTemplate mongo, MongoClient client) {
        this.mongo = mongo;
        this.client = client;
    }

    private MongoCollection<Document> users() {
        return mongo.getCollection("users");
    }

    private MongoCollection<Document> sessions() {
        return mongo.getCollection("sessions");
    }

    private synchronized void ensureIndexes() {
        if (indexed) return;
        users().createIndex(ascending("email"), new IndexOptions().unique(true));
        sessions().createIndex(ascending("expiresAt"), new IndexOptions().expireAfter(0L, TimeUnit.SECONDS));
        indexed = true;
    }

    Login register(Document input, String previousToken) {
        String email = normalizedEmail(input);
        String password = password(input);
        if (!TourRules.validEmail(email) || password.length() < 8 || password.length() > 128) {
            throw new ApiException(400, "INVALID_CREDENTIALS", "Nhập email hợp lệ và mật khẩu từ 8 đến 128 ký tự.");
        }
        ensureIndexes();
        var salt = random(16);
        var now = Instant.now().toString();
        var account = doc("_id", UUID.randomUUID().toString(), "email", email,
            "passwordHash", BASE64.encodeToString(derive(password, salt, PASSWORD_ITERATIONS)),
            "passwordSalt", BASE64.encodeToString(salt), "passwordIterations", PASSWORD_ITERATIONS,
            "displayName", "", "interests", List.of(), "createdAt", now, "updatedAt", now);
        String token = BASE64.encodeToString(random(32));
        var session = sessionDocument(token, account.getString("_id"));
        try (var transaction = client.startSession()) {
            transaction.withTransaction(() -> {
                users().insertOne(transaction, account);
                sessions().insertOne(transaction, session);
                String old = tokenKey(previousToken);
                if (old != null) sessions().deleteOne(transaction, eq("_id", old));
                return null;
            });
        } catch (MongoWriteException e) {
            if (e.getError().getCategory() == ErrorCategory.DUPLICATE_KEY) {
                throw new ApiException(409, "EMAIL_IN_USE", "Email đã có tài khoản. Hãy đăng nhập.");
            }
            throw e;
        }
        return new Login(token, identity(account));
    }

    Login login(Document input, String previousToken) {
        String email = normalizedEmail(input);
        String password = password(input);
        if (!TourRules.validEmail(email) || password.length() < 8 || password.length() > 128) throw invalidCredentials();
        ensureIndexes();
        var account = users().find(eq("email", email)).first();
        var salt = account == null ? new byte[16] : DECODER.decode(account.getString("passwordSalt"));
        int iterations = account == null ? PASSWORD_ITERATIONS : account.getInteger("passwordIterations");
        var expected = account == null ? new byte[32] : DECODER.decode(account.getString("passwordHash"));
        var actual = derive(password, salt, iterations);
        if (!MessageDigest.isEqual(actual, expected) || account == null) throw invalidCredentials();
        String token = BASE64.encodeToString(random(32));
        var now = Instant.now().toString();
        var session = sessionDocument(token, account.getString("_id"));
        try (var transaction = client.startSession()) {
            transaction.withTransaction(() -> {
                sessions().insertOne(transaction, session);
                users().updateOne(transaction, eq("_id", account.getString("_id")), set("lastLoginAt", now));
                String old = tokenKey(previousToken);
                if (old != null) sessions().deleteOne(transaction, eq("_id", old));
                return null;
            });
        }
        return new Login(token, identity(account));
    }

    String authenticate(String token) {
        String key = tokenKey(token);
        if (key == null) throw new ApiException(401, "AUTH_REQUIRED", "Đăng nhập để dùng AI và lưu tour.");
        var session = sessions().find(and(eq("_id", key), gt("expiresAt", Date.from(Instant.now())))).first();
        if (session == null) throw invalidSession();
        return session.getString("userId");
    }

    Document identity(String uid) {
        return identity(findUser(uid));
    }

    Document profile(String uid, Document patch) {
        if (patch != null) {
            var interests = list(patch.get("interests")).stream().filter(String.class::isInstance)
                .limit(8).map(i -> cut((String) i, 80)).toList();
            users().updateOne(eq("_id", uid), combine(set("displayName", text(patch.get("displayName"), 100)),
                set("interests", interests), set("updatedAt", Instant.now().toString())));
        }
        var account = findUser(uid);
        return doc("ok", true, "profile", identity(account).append("interests", account.get("interests"))
            .append("createdAt", account.get("createdAt")).append("updatedAt", account.get("updatedAt")));
    }

    void logout(String token) {
        String key = tokenKey(token);
        if (key != null) sessions().deleteOne(eq("_id", key));
    }

    private Document findUser(String uid) {
        var account = users().find(eq("_id", uid)).first();
        if (account == null) throw invalidSession();
        return account;
    }

    private Document identity(Document account) {
        return doc("uid", account.getString("_id"), "email", account.getString("email"),
            "displayName", account.getString("displayName"));
    }

    private Document sessionDocument(String token, String userId) {
        var now = Instant.now();
        return doc("_id", tokenKey(token), "userId", userId, "createdAt", Date.from(now),
            "expiresAt", Date.from(now.plus(SESSION_DURATION)));
    }

    private String normalizedEmail(Document input) {
        return input.get("email") instanceof String email ? email.strip().toLowerCase(Locale.ROOT) : "";
    }

    private String password(Document input) {
        return input.get("password") instanceof String password ? password : "";
    }

    private ApiException invalidCredentials() {
        return new ApiException(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
    }

    private ApiException invalidSession() {
        return new ApiException(401, "AUTH_INVALID", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }

    private byte[] derive(String password, byte[] salt, int iterations) {
        var spec = new PBEKeySpec(password.toCharArray(), salt, iterations, 256);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        } finally {
            spec.clearPassword();
        }
    }

    private static byte[] random(int size) {
        var bytes = new byte[size];
        RANDOM.nextBytes(bytes);
        return bytes;
    }

    private String tokenKey(String token) {
        if (token == null || !token.matches("[a-zA-Z0-9_-]{43}")) return null;
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    record Login(String token, Document user) {}
}
