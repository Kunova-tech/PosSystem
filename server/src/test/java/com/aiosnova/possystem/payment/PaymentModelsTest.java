package com.aiosnova.possystem.payment;

import static com.aiosnova.possystem.payment.PaymentModels.*;
import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class PaymentModelsTest {
    private static final Instant NOW = Instant.parse("2026-12-28T12:30:00Z");

    private PaymentTender tender(MethodType type, String applied, String received, int position) {
        return new PaymentTender((long) position, 1L, "payment", type == MethodType.CASH ? 1L : 2L,
                type.name(), type, new BigDecimal(applied), new BigDecimal(received), position, NOW);
    }

    private Payment payment(String total, String reason, PaymentTender... tenders) {
        return new Payment("payment", 1L, "visit", "request", "a".repeat(64), "R202612280001",
                new BigDecimal(total), "Table 01", "Demo", null, null, "Cashier", reason, NOW, List.of(tenders));
    }

    @Test
    void preservesRepeatedMethodsAndAppliesOnlyTheAmountDue() {
        var receipt = payment("38", null,
                tender(MethodType.CASH, "10", "10", 1),
                tender(MethodType.CASH, "10", "10", 2),
                tender(MethodType.CARD, "10", "10", 3),
                tender(MethodType.QR, "5", "5", 4),
                tender(MethodType.CASH, "3", "5", 5));
        assertEquals(new BigDecimal("38.00"), receipt.totalAmount());
        assertEquals(5, receipt.tenders().size());
        assertEquals(new BigDecimal("2.00"), receipt.tenders().getLast().changeAmount());
        assertThrows(UnsupportedOperationException.class, () -> receipt.tenders().clear());
    }

    @Test
    void rejectsPartialOverpaidAndDuplicateTenderPositions() {
        var cash = tender(MethodType.CASH, "10", "10", 1);
        assertThrows(IllegalArgumentException.class, () -> payment("11", null, cash));
        assertThrows(IllegalArgumentException.class, () -> payment("9", null, cash));
        assertThrows(IllegalArgumentException.class, () -> payment("20", null, cash, cash));
        assertThrows(IllegalArgumentException.class, () -> payment("12", null,
                tender(MethodType.CASH, "10", "20", 1), tender(MethodType.QR, "2", "2", 2)));
    }

    @Test
    void onlyCashCanProduceChange() {
        for (var type : List.of(MethodType.CARD, MethodType.QR, MethodType.OTHER)) {
            assertThrows(IllegalArgumentException.class, () -> tender(type, "10", "10.01", 1));
        }
        assertThrows(IllegalArgumentException.class, () -> tender(MethodType.CASH, "2", "1", 1));
        assertThrows(IllegalArgumentException.class, () -> tender(MethodType.CASH, "0", "0", 1));
    }

    @Test
    void zeroCheckoutNeedsAReasonInsteadOfATender() {
        assertTrue(payment("0", "Gift").tenders().isEmpty());
        assertThrows(IllegalArgumentException.class, () -> payment("0", null));
        assertThrows(IllegalArgumentException.class, () -> payment("0", "  "));
        var cash = tender(MethodType.CASH, "1", "1", 1);
        assertThrows(IllegalArgumentException.class, () -> payment("0", "Gift", cash));
        assertThrows(IllegalArgumentException.class, () -> payment("1", "Gift", cash));
    }

    @Test
    void rejectsTendersFromAnotherCatalogOrCheckout() {
        for (long catalog : List.of(1L, 2L)) {
            var foreign = new PaymentTender(1L, catalog, catalog == 1 ? "other" : "payment", 1L,
                    "Cash", MethodType.CASH, BigDecimal.ONE, BigDecimal.ONE, 1, NOW);
            assertThrows(IllegalArgumentException.class, () -> payment("1", null, foreign));
        }
    }

    @Test
    void enforcesExactDecimalRangeWithoutRounding() {
        String max = "99999999999999.99";
        payment(max, null, tender(MethodType.CARD, max, max, 1));
        for (String invalid : List.of("-1", "0.001", "100000000000000.00")) {
            assertThrows(IllegalArgumentException.class, () -> tender(MethodType.CASH, invalid, invalid, 1));
        }
    }

    @Test
    void validatesSessionLifetime() {
        new TableSession("visit", 1L, 2L, SessionStatus.OPEN, NOW, null, 0);
        new TableSession("visit", 1L, 2L, SessionStatus.CLOSED, NOW, NOW, 1);
        assertThrows(IllegalArgumentException.class,
                () -> new TableSession("visit", 1L, 2L, SessionStatus.OPEN, NOW, NOW, 1));
        assertThrows(IllegalArgumentException.class,
                () -> new TableSession("visit", 1L, 2L, SessionStatus.CLOSED, NOW, null, 1));
        assertThrows(IllegalArgumentException.class,
                () -> new TableSession("visit", 1L, 2L, SessionStatus.CLOSED, NOW, NOW.minusSeconds(1), 1));
    }

    @Test
    void validatesMethodNameAndSequenceLimit() {
        var method = new PaymentMethod(1L, 1L, " Cash ", MethodType.CASH, 1, true, NOW, NOW);
        assertEquals("Cash", method.name());
        assertThrows(IllegalArgumentException.class,
                () -> new PaymentMethod(1L, 1L, " ", MethodType.CASH, 1, true, NOW, NOW));
        var day = LocalDate.of(2026, 12, 28);
        new ReceiptDailySequence(1L, day, 9999);
        assertThrows(IllegalArgumentException.class, () -> new ReceiptDailySequence(1L, day, 10000));
    }
}
