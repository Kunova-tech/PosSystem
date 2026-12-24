package com.aiosnova.possystem.order;

import static com.aiosnova.possystem.order.OrderModels.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.aiosnova.possystem.table.DiningTableService;
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.h2.jdbcx.JdbcConnectionPool;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.core.io.ClassPathResource;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

class OrderServiceTest {
    JdbcTemplate jdbc;
    OrderService service;
    OrderPricing pricing;
    TransactionTemplate tx;
    @BeforeEach void setup() {
        var ds = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", "");
        jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY)");
        jdbc.execute("CREATE TABLE dining_tables (id BIGINT PRIMARY KEY, catalog_id BIGINT, name VARCHAR(80), seats INT, status VARCHAR(8), shape VARCHAR(8))");
        jdbc.update("INSERT INTO pos_catalogs VALUES (1), (2)");
        jdbc.update("INSERT INTO dining_tables VALUES (10,1,'A',4,'ACTIVE','SQUARE'), (11,1,'B',4,'ACTIVE','ROUND'), (20,2,'Other',4,'ACTIVE','SQUARE')");
        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V15__create_pos_orders.sql"), new ClassPathResource("db/migration/V16__add_sequential_order_numbers.sql"), new ClassPathResource("db/migration/V17__add_daily_order_numbers.sql"), new ClassPathResource("db/migration/V18__drop_order_request_snapshot.sql")).execute(ds);
        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V21__add_item_remark.sql")).execute(ds);
        pricing = mock(OrderPricing.class);
        when(pricing.price(eq(1L), any())).thenReturn(new PricedUnit(7L, "TEA", "Tea", new BigDecimal("7.00"), List.of(
                new OptionSnapshot(2L, 3L, null, "Ice", "Less ice", "INCLUDED", BigDecimal.ZERO))));
        service = new OrderService(jdbc, new DiningTableService(jdbc), pricing, new OrderNumbers(jdbc, java.time.Clock.fixed(java.time.Instant.parse("2026-12-21T04:00:00Z"), java.time.ZoneOffset.ofHours(8))));
        tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
    }
    CreateRequest request() {
        var unit = new UnitRequest(7L, new BigDecimal("7.00"), List.of(new Selection(2L, List.of(3L))));
        return new CreateRequest(UUID.randomUUID(), 10L, "Serve together", List.of(unit, unit, unit));
    }
    Order create(CreateRequest request) { return tx.execute(status -> service.create(1L, request)); }
    @Test void voidReasonsPersistDeduplicateAndStayWithinCatalog() {
        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V23__create_void_reasons.sql")).execute(jdbc.getDataSource());
        assertEquals("Wrong item", tx.execute(status -> service.addVoidReason(1L, " Wrong item ")));
        assertEquals("Wrong item", tx.execute(status -> service.addVoidReason(1L, "Wrong item")));
        assertEquals(List.of("Wrong item"), service.voidReasons(1L));
        assertTrue(service.voidReasons(2L).isEmpty());
        assertEquals("Wrong item", tx.execute(status -> service.addVoidReason(2L, "Wrong item")));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM pos_void_reasons", Integer.class));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.addVoidReason(1L, " ")));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.addVoidReason(1L, "x".repeat(501))));
    }
    @Test void editsUnpaidPortionAndAddsIndependentCopiesWithServerPrices() {
        var saved = create(request());
        var unit = saved.units().getFirst();
        var item = new UnitRequest(7L, new BigDecimal("7.00"), List.of(new Selection(2L, List.of(3L))), "No onion");
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.editUnit(2L, unit.id(), new EditUnitRequest(10L, 0, 3, item))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.editUnit(1L, unit.id(), new EditUnitRequest(11L, 0, 3, item))));
        var result = tx.execute(status -> service.editUnit(1L, unit.id(), new EditUnitRequest(10L, 0, 3, item)));
        assertEquals(5, result.getFirst().units().size());
        var edited = service.find(1L, saved.id()).units().getFirst();
        assertEquals(unit.id(), edited.id());
        assertEquals(1, edited.version());
        assertEquals("No onion", edited.remark());
        assertEquals(3, result.getFirst().units().stream().filter(row -> row.remark().equals("No onion")).count());
        assertEquals(unit.options(), edited.options());
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.editUnit(1L, unit.id(), new EditUnitRequest(10L, 0, 3, item))));
        jdbc.update("UPDATE pos_order_units SET payment_status = 'PAID' WHERE id = ?", unit.id());
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.editUnit(1L, unit.id(), new EditUnitRequest(10L, 1, 1, item))));
    }
    @Test void itemRemarksPersistAndChangedRemarksCannotReuseRequestKey() {
        var base = request();
        var unit = base.units().getFirst();
        var input = new UnitRequest(unit.itemId(), unit.expectedPrice(), unit.selections(), " No onion ");
        var request = new CreateRequest(base.requestKey(), base.tableId(), base.note(), List.of(input));
        var saved = create(request);
        assertEquals("No onion", saved.units().getFirst().remark());
        assertEquals(saved, create(request));
        var changed = new UnitRequest(unit.itemId(), unit.expectedPrice(), unit.selections(), "Extra onion");
        assertThrows(ResponseStatusException.class, () -> create(new CreateRequest(base.requestKey(), base.tableId(), base.note(), List.of(changed))));
        var transferred = tx.execute(status -> service.transfer(1L, new TransferRequest(10L, 11L, List.of(new UnitVersion(UUID.fromString(saved.units().getFirst().id()), 0)))));
        assertEquals("No onion", transferred.getFirst().units().getFirst().remark());
    }
    @Test void wholeOrderVoidIsAtomicAndRequiresCompleteCurrentPortions() {
        jdbc.execute("ALTER TABLE pos_order_units ADD COLUMN void_reason VARCHAR(500)");
        jdbc.execute("ALTER TABLE pos_order_units DROP CONSTRAINT chk_unit_payment");
        jdbc.execute("ALTER TABLE pos_order_units ADD CONSTRAINT chk_unit_payment CHECK (payment_status IN ('UNPAID', 'PAID', 'VOIDED'))");
        var saved = create(request());
        var units = saved.units().stream().map(unit -> new UnitVersion(UUID.fromString(unit.id()), unit.version())).toList();
        var stale = new ArrayList<>(units);
        stale.set(1, new UnitVersion(units.get(1).id(), units.get(1).version() + 1));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidOrder(1L, saved.id(), new VoidOrderRequest(10L, "Cancelled", stale))));
        assertEquals(3, service.list(1L).getFirst().units().size());
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidOrder(1L, saved.id(), new VoidOrderRequest(10L, "Cancelled", units.subList(0, 2)))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidOrder(2L, saved.id(), new VoidOrderRequest(10L, "Cancelled", units))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidOrder(1L, saved.id(), new VoidOrderRequest(10L, " ", units))));
        assertTrue(tx.execute(status -> service.voidOrder(1L, saved.id(), new VoidOrderRequest(10L, "Cancelled", units))).isEmpty());
        assertTrue(service.find(1L, saved.id()).units().stream().allMatch(unit -> unit.paymentStatus().equals("VOIDED")));
        assertEquals(3, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_units WHERE void_reason = 'Cancelled'", Integer.class));
    }
    @Test void voidPreservesSnapshotAndRemovesPortionFromUnpaidList() {
        jdbc.execute("ALTER TABLE pos_order_units ADD COLUMN void_reason VARCHAR(500)");
        jdbc.execute("ALTER TABLE pos_order_units DROP CONSTRAINT chk_unit_payment");
        jdbc.execute("ALTER TABLE pos_order_units ADD CONSTRAINT chk_unit_payment CHECK (payment_status IN ('UNPAID', 'PAID', 'VOIDED'))");
        var saved = create(request());
        var unit = saved.units().getFirst();
        for (String reason : Arrays.asList(null, "", "   ")) {
            var invalid = assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidUnit(1L, unit.id(), new VoidRequest(10L, unit.version(), reason))));
            assertEquals(400, invalid.getStatusCode().value());
        }
        var result = tx.execute(status -> service.voidUnit(1L, unit.id(), new VoidRequest(10L, unit.version(), " Wrong item ")));
        assertEquals("Wrong item", jdbc.queryForObject("SELECT void_reason FROM pos_order_units WHERE id = ?", String.class, unit.id()));
        assertEquals(2, result.getFirst().units().size());
        var stored = service.find(1L, saved.id()).units().getFirst();
        assertEquals("VOIDED", stored.paymentStatus());
        assertEquals(unit.options(), stored.options());
        assertEquals(unit.price(), stored.price());
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidUnit(1L, unit.id(), new VoidRequest(10L, unit.version(), "Wrong item"))));
        var other = saved.units().get(1);
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidUnit(2L, other.id(), new VoidRequest(10L, other.version(), "Wrong item"))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidUnit(1L, other.id(), new VoidRequest(11L, other.version(), "Wrong item"))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidUnit(1L, other.id(), new VoidRequest(10L, other.version() + 1, "Wrong item"))));
        jdbc.update("UPDATE pos_order_units SET payment_status = 'PAID' WHERE id = ?", other.id());
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.voidUnit(1L, other.id(), new VoidRequest(10L, other.version(), "Wrong item"))));
    }
    @Test void storesThreeIndependentPortionsAndOptionSnapshots() {
        var saved = create(request());
        assertEquals(3, saved.units().size());
        assertEquals(3, saved.units().stream().map(Unit::id).distinct().count());
        assertTrue(saved.units().stream().allMatch(u -> u.tableId() == 10L && u.paymentStatus().equals("UNPAID") && u.options().getFirst().name().equals("Less ice")));
        assertEquals(3, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_unit_options", Integer.class));
        assertEquals(saved, service.find(1L, saved.id()));
        assertThrows(ResponseStatusException.class, () -> service.find(2L, saved.id()));
    }
    @Test void retryReturnsOriginalPortionIdsEvenWhenPricesHaveChanged() {
        var request = request();
        var saved = create(request);
        when(pricing.price(any(), any())).thenThrow(new IllegalStateException("Changed menu"));
        assertEquals(saved, create(request));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_orders", Integer.class));
        var changed = new CreateRequest(request.requestKey(), 11L, request.note(), request.units());
        assertThrows(ResponseStatusException.class, () -> create(changed));
    }
    @Test void retryRejectsChangedOrderDetails() {
        var request = request();
        create(request);
        var original = request.units().getFirst();
        var alternatives = List.of(
                new UnitRequest(8L, original.expectedPrice(), original.selections()),
                new UnitRequest(7L, new BigDecimal("8.00"), original.selections()),
                new UnitRequest(7L, original.expectedPrice(), List.of(new Selection(2L, List.of(4L)))));
        for (var unit : alternatives) {
            assertThrows(ResponseStatusException.class, () -> create(new CreateRequest(
                    request.requestKey(), 10L, request.note(), List.of(unit, original, original))));
        }
        assertThrows(ResponseStatusException.class, () -> create(new CreateRequest(request.requestKey(), 10L, "Changed", request.units())));
        assertThrows(ResponseStatusException.class, () -> create(new CreateRequest(request.requestKey(), 10L, request.note(), List.of(original))));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_orders", Integer.class));
    }
    @Test void retryAfterTransferAndPaymentUsesOriginalOrderDetails() {
        var request = request();
        var saved = create(request);
        var unit = saved.units().getFirst();
        tx.executeWithoutResult(status -> service.transfer(1L, new TransferRequest(
                10L, 11L, List.of(new UnitVersion(UUID.fromString(unit.id()), 0)))));
        jdbc.update("UPDATE pos_order_units SET payment_status = 'PAID' WHERE order_id = ?", saved.id());
        var equivalent = new UnitRequest(7L, new BigDecimal("7"), request.units().getFirst().selections());
        var retried = create(new CreateRequest(request.requestKey(), 10L,
                "  " + request.note() + "  ", List.of(equivalent, equivalent, equivalent)));
        assertEquals(saved.id(), retried.id());
        assertTrue(retried.units().stream().allMatch(row -> row.paymentStatus().equals("PAID")));
        assertEquals(1, retried.units().stream().filter(row -> row.tableId() == 11L).count());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_orders", Integer.class));
    }
    @Test void orderAndPortionIdsAreSequentialNumbers() {
        var first = create(request());
        var second = create(request());
        assertEquals("202612210001", first.number());
        assertEquals("202612210002", second.number());
        assertEquals(List.of(1L, 2L, 3L), first.units().stream().map(Unit::number).sorted().toList());
        assertEquals(List.of(4L, 5L, 6L), second.units().stream().map(Unit::number).sorted().toList());
    }
    @Test void concurrentRetriesOnlyCreateOneOrder() throws Exception {
        var request = request();
        var executor = Executors.newFixedThreadPool(2);
        try {
            var first = executor.submit(() -> create(request));
            var second = executor.submit(() -> create(request));
            assertEquals(first.get(10, TimeUnit.SECONDS).id(), second.get(10, TimeUnit.SECONDS).id());
            assertEquals(3, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_units", Integer.class));
        } finally { executor.shutdownNow(); }
    }
    @Test void movesOnePortionWithoutMovingItsSiblingsOrChangingItsIdentity() {
        var saved = create(request());
        var unit = saved.units().getFirst();
        tx.executeWithoutResult(status -> service.transfer(1L, new TransferRequest(10L, 11L, List.of(new UnitVersion(UUID.fromString(unit.id()), 0)))));
        var updated = service.find(1L, saved.id());
        assertEquals(1, updated.units().stream().filter(u -> u.tableId() == 11L).count());
        assertEquals(2, updated.units().stream().filter(u -> u.tableId() == 10L).count());
        var moved = updated.units().stream().filter(u -> u.id().equals(unit.id())).findFirst().orElseThrow();
        assertEquals(unit.options(), moved.options());
        assertEquals(unit.price(), moved.price());
        assertEquals(1, moved.version());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_unit_transfers", Integer.class));
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status -> service.transfer(1L,
                new TransferRequest(10L, 11L, List.of(new UnitVersion(UUID.fromString(unit.id()), 0))))));
    }
    @Test void failedMultiPortionTransferRollsBackEarlierMovesAndRejectsCrossCatalogTargets() {
        var saved = create(request());
        var first = UUID.fromString(saved.units().getFirst().id());
        var missing = UUID.randomUUID();
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status -> service.transfer(1L,
                new TransferRequest(10L, 11L, List.of(new UnitVersion(first, 0), new UnitVersion(missing, 0))))));
        assertTrue(service.find(1L, saved.id()).units().stream().allMatch(u -> u.tableId() == 10L));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_unit_transfers", Integer.class));
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status -> service.transfer(1L,
                new TransferRequest(10L, 20L, List.of(new UnitVersion(first, 0))))));
    }
    @Test void paidPortionsCannotMove() {
        var unit = create(request()).units().getFirst();
        jdbc.update("UPDATE pos_order_units SET payment_status = 'PAID' WHERE id = ?", unit.id());
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status -> service.transfer(1L,
                new TransferRequest(10L, 11L, List.of(new UnitVersion(UUID.fromString(unit.id()), 0))))));
    }
    @Test void wholeTableMoveRejectsAnIncompleteSnapshotWithoutMovingAnyPortion() {
        var saved = create(request());
        var first = saved.units().getFirst();
        assertThrows(ResponseStatusException.class, () -> tx.executeWithoutResult(status -> service.transfer(1L,
                new TransferRequest(10L, 11L, List.of(new UnitVersion(UUID.fromString(first.id()), first.version())), true))));
        assertTrue(service.find(1L, saved.id()).units().stream().allMatch(unit -> unit.tableId() == 10L));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_unit_transfers", Integer.class));
    }
    @Test void wholeTableMoveIncludesAllUnpaidOrdersAndLeavesPaidPortionsAtTheirTable() {
        var first = create(request());
        var second = create(request());
        var paid = first.units().getFirst();
        jdbc.update("UPDATE pos_order_units SET payment_status = 'PAID' WHERE id = ?", paid.id());
        var portions = service.list(1L).stream().flatMap(order -> order.units().stream())
                .map(unit -> new UnitVersion(UUID.fromString(unit.id()), unit.version())).toList();
        tx.executeWithoutResult(status -> service.transfer(1L, new TransferRequest(10L, 11L, portions, true)));
        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_units WHERE table_id=11", Integer.class));
        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM pos_order_unit_transfers", Integer.class));
        assertEquals(10L, service.find(1L, first.id()).units().stream().filter(unit -> unit.id().equals(paid.id())).findFirst().orElseThrow().tableId());
        assertTrue(service.find(1L, second.id()).units().stream().allMatch(unit -> unit.tableId() == 11L));
    }
}
