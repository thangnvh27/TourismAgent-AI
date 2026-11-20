package vn.vietjourney;

import com.mongodb.ReadConcern;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import com.mongodb.client.ClientSession;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.ReplaceOptions;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.slf4j.LoggerFactory;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Pattern;

import static com.mongodb.client.model.Filters.*;
import static com.mongodb.client.model.Indexes.*;
import static com.mongodb.client.model.Updates.*;
import static vn.vietjourney.Data.*;

@Component
class MongoStore {
    static final String COLLECTION = "vietjourney_documents";
    static final String ITINERARIES = "itineraries";
    private static final String LEGACY_STATE_SUFFIX = "/state/current";
    private static final List<String> ITINERARY_METADATA = List.of("ownerId", "createdAt", "updatedAt", "origin");
    private final MongoTemplate mongo;
    private final MongoClient client;
    private volatile boolean indexed;
    private boolean legacyMigrated;

    MongoStore(MongoTemplate mongo, MongoClient client) {
        this.mongo = mongo;
        this.client = client;
    }

    private MongoCollection<Document> documents() {
        return mongo.getCollection(COLLECTION);
    }

    private MongoCollection<Document> itineraries() {
        return mongo.getCollection(ITINERARIES);
    }

    boolean ping() {
        var topology = mongo.executeCommand(doc("hello", 1));
        return ("isdbgrid".equals(topology.get("msg")) || topology.containsKey("setName"))
            && flag(topology, "isWritablePrimary");
    }

    synchronized void ensureIndexes() {
        if (indexed) return;
        var docs = documents();
        docs.createIndex(compoundIndex(ascending("parent", "data.ownerId"), descending("data.updatedAt", "_id")));
        docs.createIndex(compoundIndex(ascending("parent", "data.createdAt", "_id")));
        docs.createIndex(compoundIndex(ascending("parent", "data.state", "data.leaseUntil")));
        docs.createIndex(compoundIndex(ascending("parent", "data.status", "data.leaseUntil")));
        docs.createIndex(compoundIndex(ascending("parent", "data.ownerId", "data.tripId")));
        itineraries().createIndex(compoundIndex(ascending("ownerId"), descending("updatedAt", "_id")));
        indexed = true;
    }

    Document get(String path) {
        return data(documents().find(eq("_id", path)).first());
    }

    List<Document> query(String parent, Bson condition, Bson sort, int limit) {
        return documents().find(and(eq("parent", parent), condition)).sort(sort).limit(limit).into(new ArrayList<>());
    }

    <T> T transaction(Function<Transaction, T> action) {
        ensureIndexes();
        try (var session = client.startSession()) {
            var tx = new Transaction(session, documents(), itineraries());
            var options = TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                .writeConcern(WriteConcern.MAJORITY).build();
            return session.withTransaction(() -> action.apply(tx), options);
        }
    }

    @Scheduled(initialDelay = 1000, fixedDelay = 30000)
    void migrateOnStartup() {
        if (legacyMigrated) return;
        try {
            migrateLegacyItineraries();
            legacyMigrated = true;
        } catch (RuntimeException e) {
            LoggerFactory.getLogger(MongoStore.class).warn("Itinerary migration could not finish and will be retried ({})",
                e.getClass().getSimpleName());
        }
    }

    void migrateLegacyItineraries() {
        ensureIndexes();
        var oldStates = regex("_id", "^trips/[a-zA-Z0-9_-]{1,100}/state/current$");
        try (var cursor = documents().find(oldStates).projection(doc("_id", 1)).iterator()) {
            while (cursor.hasNext()) {
                String oldPath = cursor.next().getString("_id");
                String tripPath = oldPath.substring(0, oldPath.length() - LEGACY_STATE_SUFFIX.length());
                String tripId = tripPath.substring("trips/".length());
                transaction(tx -> {
                    var metadata = tx.get(tripPath);
                    if (metadata == null || "deleting".equals(metadata.get("status"))) return null;
                    var old = tx.get(oldPath);
                    if (old == null) return null;
                    if (tx.storedItinerary(tripId) == null) {
                        tx.saveItinerary(tripId, old, metadata);
                    } else {
                        tx.delete(oldPath);
                    }
                    return null;
                });
            }
        }
    }

    private static String legacyItineraryPath(String tripId) {
        return "trips/" + tripId + LEGACY_STATE_SUFFIX;
    }

    static Document data(Document wrapper) {
        return wrapper == null ? null : object(wrapper.get("data"));
    }

    static String id(Document wrapper) {
        String path = wrapper.getString("_id");
        return path.substring(path.lastIndexOf('/') + 1);
    }

    static final class Transaction {
        private final ClientSession session;
        private final MongoCollection<Document> collection;
        private final MongoCollection<Document> itineraries;

        Transaction(ClientSession session, MongoCollection<Document> collection, MongoCollection<Document> itineraries) {
            this.session = session;
            this.collection = collection;
            this.itineraries = itineraries;
        }

        Document get(String path) {
            return data(collection.find(session, eq("_id", path)).first());
        }

        Document itinerary(String tripId) {
            var current = storedItinerary(tripId);
            if (current == null) return get(legacyItineraryPath(tripId));
            current.remove("_id");
            ITINERARY_METADATA.forEach(current::remove);
            return current;
        }

        private Document storedItinerary(String tripId) {
            return itineraries.find(session, eq("_id", tripId)).first();
        }

        void saveItinerary(String tripId, Document trip, Document metadata) {
            var current = new Document(trip).append("_id", tripId).append("tripId", tripId);
            ITINERARY_METADATA.forEach(key -> current.put(key, metadata.get(key)));
            itineraries.replaceOne(session, eq("_id", tripId), current, new ReplaceOptions().upsert(true));
            delete(legacyItineraryPath(tripId));
        }

        void deleteItinerary(String tripId) {
            itineraries.deleteOne(session, eq("_id", tripId));
        }

        void set(String path, Document value) {
            var wrapper = doc("_id", path, "parent", path.substring(0, path.lastIndexOf('/')), "data", value);
            collection.replaceOne(session, eq("_id", path), wrapper, new ReplaceOptions().upsert(true));
        }

        void touch(String path) {
            collection.updateOne(session, eq("_id", path), inc("lock", 1L));
        }

        void delete(String path) {
            collection.deleteOne(session, eq("_id", path));
        }

        void deleteTree(String path) {
            var descendants = regex("_id", Pattern.compile("^" + Pattern.quote(path + "/")));
            collection.deleteMany(session, or(eq("_id", path), descendants));
        }

        void redactJobs(String uid, String tripId, String stamp) {
            var belongs = and(eq("data.ownerId", uid), eq("data.tripId", tripId));
            collection.updateMany(session, and(eq("parent", "jobs"), belongs), combine(
                setField("request", new Document()), setField("requestRetained", false),
                setField("result", new Document()), setField("state", "cancelled"), setField("updatedAt", stamp),
                setField("error", doc("status", 410, "code", "TRIP_DELETED", "message", "Chuyến đi đã được xóa."))));
            collection.updateMany(session, and(eq("parent", "mailJobs"), belongs), combine(
                setField("recipient", ""), setField("tripDeleted", true), setField("updatedAt", stamp)));
        }

        private Bson setField(String key, Object value) {
            return com.mongodb.client.model.Updates.set("data." + key, value);
        }
    }
}
