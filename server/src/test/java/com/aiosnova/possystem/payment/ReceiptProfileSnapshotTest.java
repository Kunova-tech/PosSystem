package com.aiosnova.possystem.payment;

import static org.junit.jupiter.api.Assertions.*;

import com.aiosnova.possystem.payment.PaymentModels.ReceiptProfile;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class ReceiptProfileSnapshotTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test void profileRoundTripsWithoutEmbeddingLogo() {
        var original = new ReceiptProfile("Johor\n一楼", "0123", "shop@example.test",
                "data:image/png;base64,AAAA", "SSM1", "OLD1", "SST1");
        var json = mapper.writeValueAsString(ReceiptProfileSnapshot.capture(original));
        assertFalse(mapper.readTree(json).has("logo"));
        assertFalse(json.contains(original.logo()));
        var saved = mapper.readValue(json, ReceiptProfileSnapshot.class);
        assertEquals(1, saved.version());
        assertEquals(original, saved.restore(original.logo()));
    }

    @Test void emptyProfileRemainsDistinctFromMissingSnapshot() {
        var blank = new ReceiptProfile("", "", "", null, "", "", "");
        assertEquals(blank, ReceiptProfileSnapshot.capture(blank).restore(null));
        assertNull(mapper.readValue("null", ReceiptProfileSnapshot.class));
    }

    @Test void unknownVersionCannotBeReadAsVersionOne() {
        assertThrows(IllegalArgumentException.class,
                () -> new ReceiptProfileSnapshot(2, "", "", "", "", "", ""));
    }
}
