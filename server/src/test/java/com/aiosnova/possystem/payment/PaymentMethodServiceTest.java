package com.aiosnova.possystem.payment;

import static com.aiosnova.possystem.payment.PaymentModels.*;
import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

class PaymentMethodServiceTest {
    private final JdbcConnectionPool pool = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
    private final JdbcTemplate jdbc = new JdbcTemplate(pool);
    private final TransactionTemplate tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
    private final PaymentMethodService methods = new PaymentMethodService(new PaymentMethodRepository(jdbc));

    @BeforeEach void setup() {
        jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY)");
        jdbc.execute("INSERT INTO pos_catalogs VALUES (1), (2)");
        jdbc.execute("""
                CREATE TABLE pos_payment_methods (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY, catalog_id BIGINT NOT NULL, name VARCHAR(100) NOT NULL,
                    normalized_name VARCHAR(100) GENERATED ALWAYS AS (LOWER(TRIM(name))),
                    method_type VARCHAR(8) NOT NULL, display_order INT NOT NULL, active BOOLEAN DEFAULT TRUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(catalog_id, normalized_name))
                """);
        jdbc.execute("CREATE TABLE pos_payment_tenders (catalog_id BIGINT, payment_method_id BIGINT, method_name VARCHAR(100))");
    }

    @AfterEach void close() { pool.dispose(); }

    private Long create(long catalog, String name, MethodType type) {
        return tx.execute(status -> methods.create(catalog, new PaymentMethodRequest(name, type))).id();
    }

    private void expectError(int statusCode, Runnable operation) {
        var error = assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status -> operation.run()));
        assertEquals(statusCode, error.getStatusCode().value());
    }

    @Test void namesAreNormalizedAndUniqueWithinEachCatalog() {
        var cash = create(1, " Cash ", MethodType.CASH);
        assertEquals("Cash", methods.find(1L, cash).name());
        expectError(409, () -> methods.create(1L, new PaymentMethodRequest("cash", MethodType.QR)));
        var card = create(1, "Card", MethodType.CARD);
        expectError(409, () -> methods.update(1L, card, new PaymentMethodRequest(" CASH ", MethodType.CARD)));
        assertEquals("Card", methods.find(1L, card).name());
        create(2, "Cash", MethodType.CASH);
        assertEquals(2, methods.list(1L, false).size());
    }

    @Test void rejectsCrossCatalogReadsWritesAndReorders() {
        var own = create(1, "Cash", MethodType.CASH);
        var other = create(2, "Card", MethodType.CARD);
        expectError(404, () -> methods.find(1L, other));
        expectError(404, () -> methods.update(1L, other, new PaymentMethodRequest("X", MethodType.OTHER)));
        expectError(404, () -> methods.setActive(1L, other, false));
        expectError(404, () -> methods.delete(1L, other));
        expectError(409, () -> methods.reorder(1L, List.of(other)));
        assertEquals(own, methods.list(1L, true).getFirst().id());
        assertEquals("Card", methods.find(2L, other).name());
    }

    @Test void reordersAllMethodsAndFiltersInactiveAtCheckout() {
        var cash = create(1, "Cash", MethodType.CASH);
        var card = create(1, "Card", MethodType.CARD);
        var qr = create(1, "QR", MethodType.QR);
        tx.executeWithoutResult(status -> methods.setActive(1L, card, false));
        tx.executeWithoutResult(status -> methods.setActive(1L, card, false));
        expectError(400, () -> methods.reorder(1L, List.of(qr, qr, cash)));
        expectError(409, () -> methods.reorder(1L, List.of(qr, cash)));
        assertEquals(1, methods.find(1L, cash).displayOrder());
        var order = List.of(qr, card, cash);
        for (int i = 0; i < 2; i++) {
            var result = tx.execute(status -> methods.reorder(1L, order));
            assertEquals(order, result.stream().map(PaymentMethod::id).toList());
            assertEquals(List.of(1, 2, 3), result.stream().map(PaymentMethod::displayOrder).toList());
        }
        assertEquals(List.of(qr, cash), methods.list(1L, true).stream().map(PaymentMethod::id).toList());
        tx.executeWithoutResult(status -> methods.setActive(1L, card, true));
        assertEquals(3, methods.list(1L, true).size());
    }

    @Test void preservesHistoryAndDeletesOnlyUnusedInactiveMethods() {
        var cash = create(1, "Cash", MethodType.CASH);
        var qr = create(1, "QR", MethodType.QR);
        var unused = create(1, "Voucher", MethodType.OTHER);
        jdbc.update("INSERT INTO pos_payment_tenders VALUES (1, ?, 'QR')", qr);
        expectError(409, () -> methods.delete(1L, unused));
        tx.executeWithoutResult(status -> {
            methods.setActive(1L, unused, false);
            methods.delete(1L, unused);
            methods.setActive(1L, qr, false);
            methods.update(1L, qr, new PaymentMethodRequest("DuitNow", MethodType.QR));
        });
        expectError(404, () -> methods.find(1L, unused));
        expectError(409, () -> methods.delete(1L, qr));
        expectError(409, () -> methods.setActive(1L, cash, false));
        assertFalse(methods.find(1L, qr).active());
        assertEquals("QR", jdbc.queryForObject("SELECT method_name FROM pos_payment_tenders", String.class));
    }

    @Test void simultaneousDeactivationsKeepOneMethodActive() throws Exception {
        var cash = create(1, "Cash", MethodType.CASH);
        var card = create(1, "Card", MethodType.CARD);
        var barrier = new CyclicBarrier(2);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var a = executor.submit(() -> deactivate(cash, barrier));
            var b = executor.submit(() -> deactivate(card, barrier));
            assertNotEquals(a.get(10, TimeUnit.SECONDS), b.get(10, TimeUnit.SECONDS));
        }
        assertEquals(1, methods.list(1L, true).size());
    }

    private boolean deactivate(Long id, CyclicBarrier barrier) throws Exception {
        barrier.await(5, TimeUnit.SECONDS);
        try {
            tx.executeWithoutResult(status -> methods.setActive(1L, id, false));
            return true;
        } catch (ResponseStatusException conflict) {
            assertEquals(409, conflict.getStatusCode().value());
            return false;
        }
    }
}
