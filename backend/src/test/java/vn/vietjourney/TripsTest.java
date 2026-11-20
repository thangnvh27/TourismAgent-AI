package vn.vietjourney;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.bson.Document;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static vn.vietjourney.Data.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@EnabledIfEnvironmentVariable(named = "MONGODB_TEST_URI", matches = ".+")
class TripsTest {
    static final String DATABASE = "vietjourney_test_" + UUID.randomUUID().toString().replace("-", "");
    @Autowired MockMvc http;
    @Autowired ObjectMapper mapper;
    @Autowired org.springframework.data.mongodb.core.MongoTemplate mongo;
    @Autowired MongoStore store;
    @MockitoBean N8nClient n8n;
    @MockitoBean RestaurantMenus restaurantMenus;
    @MockitoBean TripMail tripMail;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry props) {
        props.add("spring.data.mongodb.uri", () -> System.getenv("MONGODB_TEST_URI"));
        props.add("spring.data.mongodb.database", () -> DATABASE);
        props.add("DAILY_GENERATE_LIMIT", () -> "1");
    }

    @BeforeEach
    void mockProviders() {
        when(restaurantMenus.nearby(anyString())).thenReturn(new RestaurantMenus.Lookup(List.of(), "not_configured"));
        when(n8n.configured()).thenReturn(true);
        when(tripMail.configured()).thenReturn(true);
        when(tripMail.send(any(), anyString(), anyLong())).thenReturn("sent");
        when(n8n.call(eq("trip"), any())).thenReturn(doc("itinerary", itinerary()));
        when(n8n.call(eq("guide"), any())).thenReturn(doc("answer", "Chào bạn."));
    }

    @AfterAll
    void cleanDatabase() {
        mongo.getDb().drop();
    }

    @Test
    void nativeApiPersistsTripsAndEnforcesOwnershipRevisionsAndIdempotency() throws Exception {
        Cookie alice = signUp("alice@example.test");
        Cookie bob = signUp("bob@example.test");
        http.perform(get("/api/health")).andExpect(status().isOk()).andExpect(jsonPath("$.storage").value("mongodb"));
        http.perform(get("/api/config")).andExpect(status().isOk()).andExpect(jsonPath("$.configured").value(true));
        http.perform(get("/api/trips")).andExpect(status().isUnauthorized());
        http.perform(post("/api/trip").cookie(alice).header("Origin", "https://other.example")
                .contentType("application/json").content("{}")).andExpect(status().isForbidden());
        http.perform(post("/api/trip").cookie(alice).contentType("application/json").content("[]"))
            .andExpect(status().isBadRequest());
        http.perform(post("/api/trip").cookie(alice).contentType("application/json")
                .content("{\"x\":\"" + "đ".repeat(300000) + "\"}")).andExpect(status().isPayloadTooLarge());

        var request = doc("destination", doc("name", "Đà Nẵng"), "days", 1, "people", 2, "budget", 8000000);
        var queued = create(alice, "/api/trip", request, "generate-key");
        String job = queued.getString("jobId");
        String tripId = object(waitFor(alice, job).get("result")).getString("tripId");
        var itineraries = mongo.getCollection(MongoStore.ITINERARIES);
        var stored = itineraries.find(doc("_id", tripId)).first();
        var owner = mongo.getCollection("users").find(doc("email", "alice@example.test")).first().getString("_id");
        assertThat(stored).containsEntry("ownerId", owner).containsEntry("destination", "Đà Nẵng")
            .containsKeys("request", "itinerary", "budgetAudit", "packing", "warnings", "sources", "revision");
        assertThat(create(alice, "/api/trip", request, "generate-key").getString("jobId")).isEqualTo(job);
        assertThat(itineraries.countDocuments(doc("_id", tripId))).isEqualTo(1);
        verify(n8n, times(1)).call(eq("trip"), any());
        http.perform(get("/api/trips/" + tripId).cookie(bob)).andExpect(status().isNotFound());
        http.perform(get("/api/trips").cookie(alice))
            .andExpect(status().isOk()).andExpect(jsonPath("$.trips[0].id").value(tripId));

        var guide = create(alice, "/api/guide", doc("tripId", tripId, "question", "Ăn gì?", "mode", "ask"), "guide-key");
        assertThat(object(waitFor(alice, guide.getString("jobId")).get("result")).getString("answer")).isEqualTo("Chào bạn.");
        http.perform(get("/api/trips/" + tripId + "/messages").cookie(alice))
            .andExpect(status().isOk()).andExpect(jsonPath("$.messages[0].role").value("user"))
            .andExpect(jsonPath("$.messages[1].role").value("assistant"));

        var email = doc("tripId", tripId, "expectedRevision", 0, "email", "traveller@example.test");
        assertThat(postOk(alice, "/api/email", email).getBoolean("emailSent")).isTrue();
        assertThat(postOk(alice, "/api/email", email).getBoolean("idempotent")).isTrue();
        verify(tripMail, times(1)).send(argThat(snapshot -> object(snapshot.get("budgetAudit")).equals(object(stored.get("budgetAudit")))),
            eq("alice@example.test"), eq(0L));
        verify(n8n, never()).forward(anyString(), any());
        http.perform(get("/api/trips/" + tripId).cookie(alice)).andExpect(jsonPath("$.emailSent").value(true));

        String path = "/api/trips/" + tripId;
        var first = postOk(alice, path + "/budget", doc("expectedRevision", 0, "costSettings", doc("arrivalPerPerson", 300000, "arrivalKnown", true)));
        var second = postOk(alice, path + "/budget", doc("expectedRevision", 0, "costSettings", doc("arrivalPerPerson", 100000)));
        String approve = path + "/proposals/" + first.getString("proposalId") + "/approve";
        var receipt = doc("confirmed", true, "expectedRevision", 0);
        var applied = postOk(alice, approve, receipt);
        assertThat(integer(applied, "revision")).isEqualTo(1);
        assertThat(integer(itineraries.find(doc("_id", tripId)).first(), "revision")).isEqualTo(1);
        assertThat(postOk(alice, approve, receipt).getBoolean("idempotent")).isTrue();
        http.perform(post(path + "/proposals/" + second.getString("proposalId") + "/approve")
                .cookie(alice).contentType("application/json").content(mapper.writeValueAsBytes(receipt)))
            .andExpect(status().isConflict());
        var undone = postOk(alice, path + "/undo", doc("expectedRevision", 1));
        assertThat(integer(undone, "revision")).isEqualTo(2);
        assertThat(integer(itineraries.find(doc("_id", tripId)).first(), "revision")).isEqualTo(2);
        assertThat(n(object(object(undone.get("request")).get("costSettings")), "arrivalPerPerson")).isZero();

        http.perform(delete(path).cookie(alice)).andExpect(status().isOk());
        assertThat(itineraries.find(doc("_id", tripId)).first()).isNull();
        http.perform(get(path).cookie(alice)).andExpect(status().isNotFound());
        http.perform(get("/api/jobs/" + job).cookie(alice))
            .andExpect(status().isOk()).andExpect(jsonPath("$.state").value("cancelled"));
    }

    @Test
    void separatesLocalEmailReceiptsFromRealDelivery() throws Exception {
        Cookie user = signUp("local-mail@example.test");
        var request = doc("destination", "Đà Nẵng", "days", 1, "people", 2, "budget", 8000000, "sendEmail", true);
        var job = create(user, "/api/trip", request, "local-mail-tour").getString("jobId");
        var completed = waitFor(user, job);
        assertThat(completed).containsEntry("emailRequested", true);
        var tripId = object(completed.get("result")).getString("tripId");
        var email = doc("tripId", tripId, "expectedRevision", 0);
        when(tripMail.testMode()).thenReturn(true);
        assertThat(postOk(user, "/api/email", email)).containsEntry("emailTestMode", true);
        assertThat(postOk(user, "/api/email", email)).containsEntry("idempotent", true);
        when(tripMail.testMode()).thenReturn(false);
        assertThat(postOk(user, "/api/email", email)).containsEntry("emailTestMode", false).doesNotContainKey("idempotent");
        verify(tripMail, times(2)).send(any(), eq("local-mail@example.test"), eq(0L));
        http.perform(get("/api/trips/" + tripId).cookie(user)).andExpect(jsonPath("$.emailTestMode").value(false));
    }

    @Test
    void rejectsInfeasibleRequestsBeforeQuotaAndShowsEmailAvailability() throws Exception {
        Cookie user = signUp("budget@example.test");
        var request = doc("destination", "Đà Nẵng", "days", 1, "people", 2, "budget", 500000);
        http.perform(post("/api/trip").cookie(user).header("Idempotency-Key", "too-low-budget")
                .contentType("application/json").content(mapper.writeValueAsBytes(request)))
            .andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("BUDGET_INSUFFICIENT"));
        verifyNoInteractions(restaurantMenus);
        request.put("budget", 8000000);
        var job = create(user, "/api/trip", request, "valid-budget").getString("jobId");
        assertThat(object(waitFor(user, job).get("result"))).containsEntry("menuLookup", "not_configured");
        http.perform(post("/api/trip").cookie(user).header("Idempotency-Key", "second-valid-budget")
                .contentType("application/json").content(mapper.writeValueAsBytes(request)))
            .andExpect(status().isTooManyRequests()).andExpect(jsonPath("$.code").value("DAILY_LIMIT"));
        when(tripMail.configured()).thenReturn(false);
        http.perform(get("/api/config")).andExpect(jsonPath("$.emailEnabled").value(false));
        verify(n8n, times(1)).call(eq("trip"), any());
    }

    @Test
    void accountsStoreHashedCredentialsAndRevokeSessions() throws Exception {
        var registration = http.perform(post("/api/auth/register").contentType("application/json")
                .content(credentials("Test@Example.test", "password-valid")))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.user.email").value("test@example.test"))
            .andExpect(jsonPath("$.user.passwordHash").doesNotExist())
            .andReturn().getResponse();
        var first = registration.getCookie(Accounts.COOKIE);
        assertThat(first.isHttpOnly()).isTrue();
        assertThat(registration.getHeader("Set-Cookie")).contains("SameSite=Strict");
        http.perform(get("/api/auth/session").cookie(first))
            .andExpect(status().isOk()).andExpect(jsonPath("$.user.email").value("test@example.test"));

        var stored = mongo.getCollection("users").find(new Document("email", "test@example.test")).first();
        assertThat(stored.getString("passwordHash")).isNotBlank().isNotEqualTo("password-valid");
        assertThat(stored.getString("passwordSalt")).isNotBlank();
        assertThat(stored).doesNotContainKey("password");
        assertThat(mongo.getCollection("sessions").find(new Document("userId", stored.getString("_id"))).first()
            .getString("_id")).isNotEqualTo(first.getValue());
        http.perform(post("/api/auth/register").contentType("application/json")
                .content(credentials("TEST@EXAMPLE.TEST", "another-password")))
            .andExpect(status().isConflict());
        http.perform(post("/api/auth/login").contentType("application/json")
                .content(credentials("test@example.test", "incorrect-password")))
            .andExpect(status().isUnauthorized());
        long sessions = mongo.getCollection("sessions").countDocuments();
        http.perform(post("/api/auth/login").contentType("application/json")
                .content(credentials("missing@example.test", "password-valid")))
            .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"))
            .andExpect(header().doesNotExist("Set-Cookie"));
        assertThat(mongo.getCollection("sessions").countDocuments()).isEqualTo(sessions);
        var second = http.perform(post("/api/auth/login").cookie(first).contentType("application/json")
                .content(credentials("test@example.test", "password-valid")))
            .andExpect(status().isOk()).andReturn().getResponse().getCookie(Accounts.COOKIE);
        assertThat(second.getValue()).isNotEqualTo(first.getValue());
        http.perform(get("/api/trips").cookie(first)).andExpect(status().isUnauthorized());
        http.perform(patch("/api/me").cookie(second).contentType("application/json")
                .content(mapper.writeValueAsBytes(doc("displayName", "Người dùng", "interests", List.of("Ẩm thực")))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.profile.displayName").value("Người dùng"))
            .andExpect(jsonPath("$.profile.passwordHash").doesNotExist());
        http.perform(get("/api/trips").cookie(second).header("X-Vietjourney-User", "other-user"))
            .andExpect(status().isUnauthorized());
        http.perform(post("/api/auth/logout").cookie(second).contentType("application/json").content("{}"))
            .andExpect(status().isOk()).andExpect(header().string("Set-Cookie", org.hamcrest.Matchers.containsString("Max-Age=0")));
        http.perform(get("/api/trips").cookie(second)).andExpect(status().isUnauthorized());
    }

    @Test
    void movesPreviouslyStoredItineraryWithoutChangingOwnershipOrContents() throws Exception {
        Cookie ownerCookie = signUp("legacy-owner@example.test");
        String owner = mongo.getCollection("users").find(doc("email", "legacy-owner@example.test")).first().getString("_id");
        String tripId = "trip-legacy-test";
        String path = "trips/" + tripId;
        String timestamp = "2026-11-18T08:00:00.000Z";
        var previous = doc("tripId", tripId, "destination", "Đà Nẵng", "revision", 2, "itinerary", itinerary());
        store.transaction(tx -> {
            tx.set(path, doc("ownerId", owner, "origin", "ai", "status", "ready", "revision", 2,
                "createdAt", timestamp, "updatedAt", timestamp));
            tx.set(path + "/state/current", previous);
            return null;
        });
        http.perform(get("/api/trips/" + tripId).cookie(ownerCookie)).andExpect(status().isOk());

        store.migrateLegacyItineraries();
        store.migrateLegacyItineraries();
        var itineraries = mongo.getCollection(MongoStore.ITINERARIES);
        assertThat(itineraries.countDocuments(doc("_id", tripId))).isEqualTo(1);
        assertThat(itineraries.find(doc("_id", tripId)).first())
            .containsEntry("ownerId", owner).containsEntry("createdAt", timestamp)
            .containsEntry("updatedAt", timestamp).containsEntry("itinerary", previous.get("itinerary"));
        assertThat(store.get(path + "/state/current")).isNull();
        http.perform(get("/api/trips/" + tripId).cookie(ownerCookie))
            .andExpect(status().isOk()).andExpect(jsonPath("$.itinerary.title").value("Khám phá Đà Nẵng"));
    }

    private byte[] credentials(String email, String password) throws Exception {
        return mapper.writeValueAsBytes(doc("email", email, "password", password));
    }

    private Cookie signUp(String email) throws Exception {
        return http.perform(post("/api/auth/register").contentType("application/json")
                .content(credentials(email, "password-valid")))
            .andExpect(status().isCreated()).andReturn().getResponse().getCookie(Accounts.COOKIE);
    }

    private Document itinerary() {
        return doc("title", "Khám phá Đà Nẵng", "summary", "Lịch trình một ngày.",
            "days", List.of(doc("day", 1, "title", "Ngày đầu", "activities", List.of(
                doc("time", "08:00", "name", "Biển Mỹ Khê", "description", "Đi bộ", "cost", 0,
                    "placeId", "my-khe", "category", "activities")))));
    }

    private Document create(Cookie alice, String path, Document input, String key) throws Exception {
        return read(http.perform(post(path).cookie(alice).header("Idempotency-Key", key)
                .contentType("application/json").content(mapper.writeValueAsBytes(input)))
            .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsByteArray());
    }

    private Document postOk(Cookie alice, String path, Document input) throws Exception {
        return read(http.perform(post(path).cookie(alice)
                .contentType("application/json").content(mapper.writeValueAsBytes(input)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
    }

    private Document waitFor(Cookie alice, String job) throws Exception {
        var endpoint = "/api/jobs/" + job;
        await().atMost(Duration.ofSeconds(5)).untilAsserted(() ->
            http.perform(get(endpoint).cookie(alice)).andExpect(jsonPath("$.state").value("succeeded")));
        return read(http.perform(get(endpoint).cookie(alice)).andReturn().getResponse().getContentAsByteArray());
    }

    private Document read(byte[] bytes) throws Exception {
        return mapper.readValue(bytes, Document.class);
    }
}
