package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import com.aiosnova.possystem.payment.PaymentRequest.Tender;
import com.aiosnova.possystem.payment.PaymentRequest.Unit;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import static org.junit.jupiter.api.Assertions.*;

class PaymentRequestTest {
    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private final UUID key = new UUID(0, 9);
    private final UUID session = new UUID(0, 1);
    private final Unit first = new Unit(new UUID(0, 2), 0);
    private final Unit second = new Unit(new UUID(0, 3), 1);
    private final List<Unit> units = List.of(first, second);
    private final List<Tender> tenders = List.of(tender(1, "10", "10"), tender(2, "8", "8"));
    private final PaymentRequest original = request(units, "18", tenders, null);

    @AfterAll
    static void closeFactory() {
        FACTORY.close();
    }

    @Test
    void retriesNormalizeMoneyAndUnitOrderAndExcludeLookupKeyAndDisplayName() {
        assertTrue(valid(original));
        String expected = "592db2f112222eb50f71dd55a72273e8190f8559ffde93d632c4a8e6aa87a1c4";
        assertEquals(expected, fingerprint(original));
        var retry = new PaymentRequest(UUID.randomUUID(), session, 10L, units.reversed(),
                new BigDecimal("18.00"), List.of(tender(1, "10.0", "10.00"), tender(2, "8.00", "8")), null);
        assertEquals(expected, PaymentRequestFingerprint.generate(1, new PaymentCashier("demo", "Renamed"), retry));
    }

    @Test
    void sameKeyCannotHideChangesToScopeSelectionOrTenderDetails() {
        String expected = fingerprint(original);
        assertNotEquals(expected, PaymentRequestFingerprint.generate(2, PaymentCashier.DEMO, original));
        assertNotEquals(expected, PaymentRequestFingerprint.generate(1, new PaymentCashier("other", "Demo User"), original));
        for (var changed : List.of(
                new PaymentRequest(key, UUID.randomUUID(), 10L, units, original.totalAmount(), tenders, null),
                new PaymentRequest(key, session, 11L, units, original.totalAmount(), tenders, null),
                request(List.of(first, new Unit(second.id(), 2)), "18", tenders, null),
                request(List.of(first, new Unit(UUID.randomUUID(), 1)), "18", tenders, null),
                request(units, "18.01", tenders, null),
                request(units, "18", tenders.reversed(), null),
                request(units, "18", List.of(new Tender(1L, MethodType.QR, "Cash", BigDecimal.TEN, BigDecimal.TEN), tenders.getLast()), null),
                request(units, "18", List.of(tenders.getFirst(), tender(3, "8", "8")), null),
                request(units, "18", List.of(tenders.getFirst(), tender(2, "8", "10")), null),
                request(units, "18", List.of(tenders.getFirst(), tender(2, "7", "8")), null))) {
            assertNotEquals(expected, fingerprint(changed));
        }
    }

    @Test
    void zeroSettlementRequiresReasonAndNoTenders() {
        var free = request(units, "0", List.of(), "  招待|A  ");
        assertTrue(valid(free));
        assertEquals(fingerprint(free), fingerprint(request(units, "0.00", List.of(), "招待|A")));
        assertNotEquals(fingerprint(free), fingerprint(request(units, "0", List.of(), "招待|B")));
        assertFalse(valid(request(units, "0", List.of(), " ")));
        assertFalse(valid(request(units, "0", List.of(), "x".repeat(256))));
        assertFalse(valid(request(units, "0", tenders, "free")));
        assertFalse(valid(request(units, "18", tenders, "free")));
        assertFalse(valid(request(units, "18", List.of(), null)));
    }

    @Test
    void missingVersionIsNotVersionZero() {
        var mapper = new ObjectMapper();
        String json = mapper.writeValueAsString(original);
        assertEquals(original, mapper.readValue(json, PaymentRequest.class));
        assertFalse(valid(mapper.readValue(json.replace("\"version\":0", "\"version\":null"), PaymentRequest.class)));
        assertFalse(valid(request(List.of(), "18", tenders, null)));
        assertFalse(valid(request(Arrays.asList(first, null), "18", tenders, null)));
        assertFalse(valid(request(List.of(first, new Unit(first.id(), 1)), "18", tenders, null)));
        assertFalse(valid(request(List.of(new Unit(first.id(), -1)), "18", tenders, null)));
    }

    @Test
    void validatesMoneyAndMethodBoundaries() {
        for (String amount : List.of("0.01", "99999999999999.99")) {
            var payment = request(units, amount, List.of(tender(1, amount, amount)), null);
            assertTrue(valid(payment));
            assertEquals(64, fingerprint(payment).length());
        }
        for (String invalid : List.of("-1", "0.001", "100000000000000")) {
            assertFalse(valid(request(units, invalid, tenders, null)));
            assertFalse(valid(request(units, "18", List.of(tender(1, invalid, "18")), null)));
            assertFalse(valid(request(units, "18", List.of(tender(1, "18", invalid)), null)));
        }
        assertFalse(valid(request(units, "18", List.of(tender(0, "18", "18")), null)));
        assertFalse(valid(request(units, "18", List.of(tender(1, "0", "0")), null)));
    }

    @Test
    void selectionAndTendersCannotChangeAfterConstruction() {
        var selection = new ArrayList<>(units);
        var payments = new ArrayList<>(tenders);
        var frozen = request(selection, "18", payments, null);
        selection.clear();
        payments.clear();
        assertEquals(original, frozen);
        assertThrows(UnsupportedOperationException.class, frozen.units()::clear);
        assertThrows(UnsupportedOperationException.class, frozen.tenders()::clear);
    }

    private PaymentRequest request(List<Unit> selection, String total, List<Tender> payments, String reason) {
        return new PaymentRequest(key, session, 10L, selection, new BigDecimal(total), payments, reason);
    }

    private static Tender tender(long methodId, String applied, String received) {
        return new Tender(methodId, methodId == 1 ? MethodType.CASH : MethodType.CARD,
                methodId == 1 ? "Cash" : "Card", new BigDecimal(applied), new BigDecimal(received));
    }

    private static boolean valid(PaymentRequest request) {
        return FACTORY.getValidator().validate(request).isEmpty();
    }

    private static String fingerprint(PaymentRequest request) {
        return PaymentRequestFingerprint.generate(1, PaymentCashier.DEMO, request);
    }
}
