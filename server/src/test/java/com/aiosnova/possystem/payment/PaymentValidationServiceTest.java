package com.aiosnova.possystem.payment;

import static org.junit.jupiter.api.Assertions.*;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

class PaymentValidationServiceTest {
    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private final JdbcConnectionPool pool = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
    private final JdbcTemplate jdbc = new JdbcTemplate(pool);
    private final PaymentValidationService service = new PaymentValidationService(FACTORY.getValidator(),
            new PaymentSelectionRepository(jdbc), new PaymentMethodRepository(jdbc));
    private final UUID visit = UUID.randomUUID();
    private final PaymentRequest.Unit fish = new PaymentRequest.Unit(UUID.randomUUID(), 1);
    private final PaymentRequest.Unit tea = new PaymentRequest.Unit(UUID.randomUUID(), 0);

    @BeforeEach void setup() {
        jdbc.execute("CREATE TABLE dining_tables (id BIGINT, catalog_id BIGINT, name VARCHAR, status VARCHAR)");
        jdbc.execute("INSERT INTO dining_tables VALUES (10, 1, 'Table 10', 'ACTIVE')");
        jdbc.execute("CREATE TABLE pos_table_sessions (id VARCHAR, catalog_id BIGINT, table_id BIGINT, status VARCHAR)");
        jdbc.update("INSERT INTO pos_table_sessions VALUES (?, 1, 10, 'OPEN')", visit.toString());
        jdbc.execute("""
                CREATE TABLE pos_order_units (id VARCHAR PRIMARY KEY, catalog_id BIGINT, table_id BIGINT,
                    session_id VARCHAR, version INT, unit_price DECIMAL(16,2), payment_status VARCHAR, payment_id VARCHAR)
                """);
        add(fish, "38.00");
        add(tea, "0.01");
        jdbc.execute("""
                CREATE TABLE pos_payment_methods (id BIGINT, catalog_id BIGINT, name VARCHAR, method_type VARCHAR,
                    display_order INT, active BOOLEAN, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)
                """);
        jdbc.execute("""
                INSERT INTO pos_payment_methods (id, catalog_id, name, method_type, display_order, active) VALUES
                (1, 1, 'Cash', 'CASH', 1, TRUE), (2, 1, 'Card', 'CARD', 2, TRUE),
                (3, 1, 'DuitNow', 'QR', 3, TRUE), (4, 1, 'Voucher', 'OTHER', 4, TRUE),
                (5, 1, 'Disabled', 'CASH', 5, FALSE), (6, 2, 'Other catalog', 'CASH', 1, TRUE)
                """);
    }

    @AfterEach void close() { pool.dispose(); }
    @AfterAll static void closeFactory() { FACTORY.close(); }

    @Test void repeatedCashAndMixedTendersPreserveOrderAndReturnOnlyFinalChange() {
        var request = checkout(tender(1, "10", "10"), tender(1, "10", "10"), tender(2, "10", "10"),
                tender(3, "5", "5"), tender(1, "3", "5"));
        var result = service.validateAndCalculate(1L, request);
        assertEquals("Table 10", result.tableName());
        assertEquals(new BigDecimal("38.00"), result.totalAmount());
        assertEquals(new BigDecimal("2.00"), result.changeAmount());
        assertEquals(List.of("Cash", "Cash", "Card", "DuitNow", "Cash"),
                result.tenders().stream().map(t -> t.methodName()).toList());
        assertEquals(new BigDecimal("3.00"), result.tenders().getLast().appliedAmount());
        assertEquals(new BigDecimal("5.00"), result.tenders().getLast().receivedAmount());
        assertThrows(UnsupportedOperationException.class, result.tenders()::clear);
    }

    @Test void exactSenAcrossSelectedUnitsAndRetriesIgnoreUnselectedAdditions() {
        var request = request(List.of(tea, fish), "38.01", null, tender(3, "38.01", "38.01"));
        var result = service.validateAndCalculate(1L, request);
        assertEquals(new BigDecimal("38.01"), result.totalAmount());
        assertEquals(new BigDecimal("0.00"), result.changeAmount());
        add(new PaymentRequest.Unit(UUID.randomUUID(), 0), "100");
        assertEquals(result, service.validateAndCalculate(1L, request));
        assertEquals(3, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_units WHERE payment_status='UNPAID'", Integer.class));
    }

    @Test void complimentaryUnitsNeedReasonNoTenderAndActualZeroPrice() {
        var free = request(List.of(tea), "0", "Gift");
        reject(409, free);
        jdbc.update("UPDATE pos_order_units SET unit_price=0 WHERE id=?", tea.id().toString());
        var result = service.validateAndCalculate(1L, free);
        assertTrue(result.tenders().isEmpty());
        assertEquals(new BigDecimal("0.00"), result.changeAmount());
        reject(400, request(List.of(tea), "0", " "));
        reject(400, request(List.of(tea), "0", "Gift", tender(1, "1", "1")));
    }

    @Test void rejectsStaleVersionsEvenWhenTheTotalMatchesAndRejectsDuplicateIds() {
        reject(409, request(List.of(new PaymentRequest.Unit(fish.id(), 0)), "38", null, tender(1, "38", "38")));
        reject(409, request(List.of(fish, new PaymentRequest.Unit(UUID.randomUUID(), 0)), "38", null, tender(1, "38", "38")));
        reject(400, request(List.of(fish, fish), "76", null, tender(1, "76", "76")));
        reject(409, request(List.of(fish), "37.99", null, tender(1, "37.99", "37.99")));
    }

    @Test void paidVoidedTransferredOrUnlinkedPortionInvalidatesEntireSelection() {
        var request = request(List.of(tea, fish), "38.01", null, tender(2, "38.01", "38.01"));
        for (String change : List.of("payment_status='PAID', payment_id='P'", "payment_status='VOIDED'",
                "table_id=11", "session_id=NULL", "session_id='another'", "catalog_id=2", "version=2")) {
            jdbc.update("UPDATE pos_order_units SET " + change + " WHERE id=?", tea.id().toString());
            reject(409, request);
            jdbc.update("DELETE FROM pos_order_units WHERE id=?", tea.id().toString());
            add(tea, "0.01");
        }
    }

    @Test void enforcesCatalogTableAndOpenSession() {
        var request = checkout(tender(1, "38", "40"));
        var error = assertThrows(ResponseStatusException.class, () -> service.validateAndCalculate(2L, request));
        assertEquals(409, error.getStatusCode().value());
        reject(409, new PaymentRequest(request.requestKey(), visit, 11L, request.units(), request.totalAmount(), request.tenders(), null));
        reject(409, new PaymentRequest(request.requestKey(), UUID.randomUUID(), 10L, request.units(), request.totalAmount(), request.tenders(), null));
        jdbc.update("UPDATE dining_tables SET status='INACTIVE'");
        reject(409, request);
        jdbc.update("UPDATE dining_tables SET status='ACTIVE'");
        jdbc.update("UPDATE pos_table_sessions SET status='CLOSED'");
        reject(409, request);
    }

    @Test void unavailableOrForeignMethodsCannotSettle() {
        for (long id : List.of(5L, 6L, 99L)) reject(409, checkout(tender(id, "38", "38")));
    }

    @Test void rejectsShortPaymentsExcessApplicationsAndInvalidChange() {
        reject(400, checkout(tender(1, "37.99", "38")));
        reject(400, checkout(tender(1, "37.99", "37.99")));
        reject(400, checkout(tender(1, "38.01", "38.01")));
        reject(400, checkout(tender(1, "38", "37.99")));
        reject(400, checkout(tender(1, "10", "15"), tender(2, "28", "28")));
        for (long id : List.of(2L, 3L, 4L)) reject(400, checkout(tender(id, "38", "39")));
    }

    @Test void respectsDecimalLimitsWithoutRounding() {
        jdbc.update("UPDATE pos_order_units SET unit_price=99999999999999.99 WHERE id=?", fish.id().toString());
        String max = "99999999999999.99";
        var result = service.validateAndCalculate(1L, request(List.of(fish), max, null, tender(1, max, max)));
        assertEquals(new BigDecimal(max), result.totalAmount());
        reject(409, request(List.of(fish, tea), max, null, tender(1, max, max)));
        reject(400, checkout(tender(1, "38", "38.001")));
    }

    private void add(PaymentRequest.Unit unit, String price) {
        jdbc.update("INSERT INTO pos_order_units VALUES (?, 1, 10, ?, ?, ?, 'UNPAID', NULL)",
                unit.id().toString(), visit.toString(), unit.version(), new BigDecimal(price));
    }

    private PaymentRequest checkout(PaymentRequest.Tender... tenders) {
        return request(List.of(fish), "38", null, tenders);
    }

    private PaymentRequest request(List<PaymentRequest.Unit> units, String total, String reason, PaymentRequest.Tender... tenders) {
        return new PaymentRequest(UUID.randomUUID(), visit, 10L, units, new BigDecimal(total), List.of(tenders), reason);
    }

    private PaymentRequest.Tender tender(long method, String applied, String received) {
        var type = switch ((int) method) {
            case 2 -> MethodType.CARD;
            case 3 -> MethodType.QR;
            case 4 -> MethodType.OTHER;
            default -> MethodType.CASH;
        };
        String name = switch (type) {
            case CASH -> "Cash";
            case CARD -> "Card";
            case QR -> "DuitNow";
            case OTHER -> "Voucher";
        };
        return new PaymentRequest.Tender(method, type, name, new BigDecimal(applied), new BigDecimal(received));
    }

    private void reject(int status, PaymentRequest request) {
        var error = assertThrows(ResponseStatusException.class, () -> service.validateAndCalculate(1L, request));
        assertEquals(status, error.getStatusCode().value());
    }
}
