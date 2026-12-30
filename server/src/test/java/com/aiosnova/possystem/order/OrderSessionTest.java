package com.aiosnova.possystem.order;

import static com.aiosnova.possystem.order.OrderModels.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.aiosnova.possystem.table.DiningTableController.TableRequest;
import com.aiosnova.possystem.table.DiningTableService;
import com.aiosnova.possystem.table.TableSessionService;
import com.aiosnova.possystem.table.TableShape;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

class OrderSessionTest {
    private final JdbcConnectionPool pool = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
    private final JdbcTemplate jdbc = new JdbcTemplate(pool);
    private final TransactionTemplate tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
    private final DiningTableService tables = new DiningTableService(jdbc);
    private final OrderPricing pricing = mock(OrderPricing.class);
    private final OrderNumbers numbers = mock(OrderNumbers.class);
    private final OrderSocket socket = mock(OrderSocket.class);
    private final OrderService orders = new OrderService(jdbc, tables, pricing, numbers,
            new TableSessionService(jdbc), new OrderUpdates(socket));
    private final UnitRequest tea = new UnitRequest(7L, BigDecimal.TEN, List.of());

    private void setup(boolean withSessions) {
        jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY)");
        jdbc.execute("INSERT INTO pos_catalogs VALUES (1), (2)");
        jdbc.execute("CREATE TABLE dining_tables (id BIGINT PRIMARY KEY, catalog_id BIGINT, name VARCHAR, seats INT, status VARCHAR, shape VARCHAR)");
        jdbc.execute("INSERT INTO dining_tables VALUES (10,1,'A',4,'ACTIVE','SQUARE'), (11,1,'B',4,'ACTIVE','SQUARE'), (20,2,'C',4,'ACTIVE','SQUARE')");
        if (withSessions) jdbc.execute("""
                CREATE TABLE pos_table_sessions (id VARCHAR PRIMARY KEY, catalog_id BIGINT, table_id BIGINT,
                    status VARCHAR DEFAULT 'OPEN', closed_at TIMESTAMP, version INT DEFAULT 0,
                    UNIQUE(catalog_id, id, table_id))
                """);
        jdbc.execute("""
                CREATE TABLE pos_orders (id VARCHAR PRIMARY KEY, catalog_id BIGINT, original_table_id BIGINT,
                    request_key VARCHAR, kitchen_note VARCHAR, order_code VARCHAR, order_number BIGINT AUTO_INCREMENT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)
                """);
        String sessionColumns = withSessions ? """
                , session_id VARCHAR, payment_id VARCHAR,
                FOREIGN KEY (catalog_id, session_id, table_id) REFERENCES pos_table_sessions(catalog_id, id, table_id)
                """ : "";
        jdbc.execute("""
                CREATE TABLE pos_order_units (id VARCHAR PRIMARY KEY, catalog_id BIGINT, order_id VARCHAR,
                    unit_number BIGINT AUTO_INCREMENT, item_id BIGINT, item_code VARCHAR, item_name VARCHAR,
                    unit_price DECIMAL(16,2), table_id BIGINT, item_remark VARCHAR, open_item_fields VARCHAR,
                    version INT DEFAULT 0, payment_status VARCHAR DEFAULT 'UNPAID', kitchen_status VARCHAR DEFAULT 'PENDING',
                    void_reason VARCHAR, updated_at TIMESTAMP
                """ + sessionColumns + ")");
        jdbc.execute("CREATE TABLE pos_order_unit_options (id BIGINT, catalog_id BIGINT, unit_id VARCHAR)");
        jdbc.execute("CREATE TABLE pos_order_unit_transfers (catalog_id BIGINT, unit_id VARCHAR, from_table_id BIGINT, to_table_id BIGINT)");
        when(numbers.next()).thenReturn("202612280001");
        when(pricing.price(eq(1L), any())).thenReturn(new PricedUnit(7L, "TEA", "Tea", BigDecimal.TEN, List.of()));
    }

    @AfterEach void close() { pool.dispose(); }

    private Order add(long table) {
        var request = new CreateRequest(UUID.randomUUID(), table, "", List.of(tea));
        return tx.execute(status -> orders.create(1L, request));
    }

    private String session(long table) {
        return jdbc.queryForObject("SELECT id FROM pos_table_sessions WHERE table_id = ? AND status = 'OPEN'", String.class, table);
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + sql, Integer.class, args);
    }

    private UnitVersion ref(Unit u) { return new UnitVersion(UUID.fromString(u.id()), u.version()); }

    @Test void concurrentFirstOrdersShareOneSession() throws Exception {
        setup(true);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var a = executor.submit(() -> add(10));
            var b = executor.submit(() -> add(10));
            a.get();
            b.get();
        }
        assertEquals(2, count("pos_order_units WHERE session_id = ?", session(10)));
    }

    @Test void editAndAddReuseVisitAndRetryDoesNotReopenIt() {
        setup(true);
        var request = new CreateRequest(UUID.randomUUID(), 10L, "", List.of(tea));
        var first = tx.execute(status -> orders.create(1L, request));
        String visit = session(10);
        var extra = add(10).units().getFirst();
        var edited = tx.execute(status -> orders.editUnit(1L, extra.id(), new EditUnitRequest(10L, 0, 2, tea)));
        assertEquals(3, count("pos_order_units WHERE session_id = ?", visit));
        var copies = edited.stream().filter(o -> o.id().equals(extra.orderId())).findFirst().orElseThrow();
        tx.executeWithoutResult(status -> orders.voidOrder(1L, copies.id(),
                new VoidOrderRequest(10L, "Mistake", copies.units().stream().map(this::ref).toList())));
        assertEquals(visit, session(10));
        tx.executeWithoutResult(status -> orders.voidUnit(1L, first.units().getFirst().id(), new VoidRequest(10L, 0, "Mistake")));
        assertEquals(1, count("pos_table_sessions WHERE status='CLOSED' AND closed_at IS NOT NULL AND version=1"));
        assertEquals(first.id(), tx.execute(status -> orders.create(1L, request)).id());
        verify(socket, times(5)).changed(1L);
        assertEquals(1, count("pos_table_sessions"));
        add(10);
        assertNotEquals(visit, session(10));
    }

    @Test void transferCreatesThenReusesDestinationAndLeavesPaidHistoryBehind() {
        setup(true);
        var paid = add(10).units().getFirst();
        var a = add(10).units().getFirst();
        var b = add(10).units().getFirst();
        String source = session(10);
        jdbc.update("UPDATE pos_order_units SET payment_status='PAID', payment_id='P' WHERE id=?", paid.id());
        tx.executeWithoutResult(status -> orders.transfer(1L, new TransferRequest(10L, 11L, List.of(ref(a)))));
        assertEquals(source, session(10));
        String target = session(11);
        tx.executeWithoutResult(status -> orders.transfer(1L, new TransferRequest(10L, 11L, List.of(ref(b)), true)));
        assertEquals(2, count("pos_order_units WHERE table_id=11 AND session_id=?", target));
        assertEquals(1, count("pos_order_units WHERE table_id=10 AND session_id=? AND payment_id='P'", source));
        assertEquals(1, count("pos_table_sessions WHERE id=? AND status='CLOSED'", source));
    }

    @Test void staleTransferRollsBackNewSessionAndEarlierMoves() {
        setup(true);
        var a = add(10).units().getFirst();
        var b = add(10).units().getFirst();
        clearInvocations(socket);
        var stale = new UnitVersion(ref(b).id(), 99);
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status ->
                orders.transfer(1L, new TransferRequest(10L, 11L, List.of(ref(a), stale)))));
        assertEquals(1, count("pos_table_sessions"));
        assertEquals(2, count("pos_order_units WHERE table_id=10 AND session_id=?", session(10)));
        verifyNoInteractions(socket);
        assertEquals(0, count("pos_order_unit_transfers"));
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status ->
                orders.transfer(1L, new TransferRequest(10L, 20L, List.of(ref(a))))));
    }

    @Test void freePortionKeepsVisitOpenAndPreventsDeactivation() {
        setup(true);
        var a = add(10).units().getFirst();
        var b = add(10).units().getFirst();
        jdbc.update("UPDATE pos_order_units SET unit_price=0 WHERE id=?", b.id());
        tx.executeWithoutResult(status -> orders.voidUnit(1L, a.id(), new VoidRequest(10L, 0, "Mistake")));
        assertEquals(1, count("pos_table_sessions WHERE status='OPEN'"));
        var inactive = new TableRequest("A", 4, "INACTIVE", TableShape.SQUARE);
        var error = assertThrows(ResponseStatusException.class,
                () -> tx.executeWithoutResult(status -> tables.save(1L, 10L, inactive)));
        assertEquals(409, error.getStatusCode().value());
        tx.executeWithoutResult(status -> orders.voidUnit(1L, b.id(), new VoidRequest(10L, 0, "Mistake")));
        assertEquals("INACTIVE", tx.execute(status -> tables.save(1L, 10L, inactive)).status());
    }

    @Test void preSessionSchemaStillSupportsOrderEditsTransfersAndVoids() {
        setup(false);
        var original = add(10).units().getFirst();
        var edited = tx.execute(status -> orders.editUnit(1L, original.id(), new EditUnitRequest(10L, 0, 2, tea)));
        var refs = edited.getFirst().units().stream().map(this::ref).toList();
        var moved = tx.execute(status -> orders.transfer(1L, new TransferRequest(10L, 11L, refs, true)));
        var after = moved.getFirst().units().stream().map(this::ref).toList();
        assertTrue(tx.execute(status -> orders.voidOrder(1L, original.orderId(),
                new VoidOrderRequest(11L, "Cancelled", after))).isEmpty());
        assertEquals(2, count("pos_order_units WHERE table_id=11 AND payment_status='VOIDED'"));
    }

    @Test void partialTransferAdoptsOnlyOutstandingLegacyUnits() {
        setup(true);
        jdbc.update("""
                INSERT INTO pos_order_units (id, catalog_id, table_id, payment_status)
                VALUES ('old-paid',1,10,'PAID'), ('old-void',1,10,'VOIDED'), ('other',2,20,'UNPAID')
                """);
        var portion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO pos_order_units (id, catalog_id, table_id) VALUES (?,1,10), ('stay',1,10), ('target',1,11)
                """, portion.toString());
        tx.executeWithoutResult(status -> orders.transfer(1L,
                new TransferRequest(10L, 11L, List.of(new UnitVersion(portion, 0)))));
        assertEquals(1, count("pos_order_units WHERE session_id=? AND id='stay'", session(10)));
        assertEquals(2, count("pos_order_units WHERE session_id=?", session(11)));
        assertEquals(3, count("pos_order_units WHERE session_id IS NULL"));
    }
}
