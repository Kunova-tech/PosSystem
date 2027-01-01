package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.account.PosRuntimeFilter;
import com.aiosnova.possystem.account.PosSessionService;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.aiosnova.possystem.catalog.PosCatalogRepository;
import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.order.OrderSocket;
import com.aiosnova.possystem.order.OrderUpdates;
import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import com.aiosnova.possystem.payment.PaymentModels.Payment;
import com.aiosnova.possystem.table.DiningTableService;
import com.aiosnova.possystem.table.TableSessionService;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Collections;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.TransactionExecution;
import org.springframework.transaction.TransactionExecutionListener;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class PaymentTransactionServiceTest {
    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private final JdbcConnectionPool pool = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
    private final JdbcTemplate jdbc = new JdbcTemplate(pool);
    private final DataSourceTransactionManager manager = new DataSourceTransactionManager(pool);
    private final OrderSocket socket = mock(OrderSocket.class);
    private final UUID visit = UUID.randomUUID();
    private final UUID fish = UUID.randomUUID();
    private final UUID gift = UUID.randomUUID();
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-29T16:00:00Z"), ZoneId.of("Asia/Kuala_Lumpur"));
    private PaymentTransactionService service;

    private PaymentTransactionService service(Clock time) {
        var methods = new PaymentMethodRepository(jdbc);
        var validation = new PaymentValidationService(FACTORY.getValidator(), new PaymentSelectionRepository(jdbc), methods);
        var payments = new PaymentRepository(jdbc) {
            @Override SettlementContext settlementContext(Long catalogId) {
                var context = super.settlementContext(catalogId);
                return new SettlementContext(context.merchantName(), Instant.ofEpochSecond(time.instant().getEpochSecond()),
                        context.profile());
            }
        };
        var target = new PaymentTransactionService(methods, payments, validation,
                new TableSessionService(jdbc), new OrderUpdates(socket), time.getZone().getId());
        return transactional(target);
    }

    private <T> T transactional(T target) {
        var proxy = new ProxyFactory(target);
        var advice = new TransactionInterceptor();
        advice.setTransactionManager(manager);
        advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        proxy.addAdvice(advice);
        @SuppressWarnings("unchecked")
        T serviceProxy = (T) proxy.getProxy();
        return serviceProxy;
    }

    @BeforeEach void setup() {
        jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY, company_id BIGINT, group_id BIGINT)");
        jdbc.execute("INSERT INTO pos_catalogs VALUES (1, 1, NULL), (2, NULL, 2)");
        jdbc.execute("""
                CREATE TABLE companies (id BIGINT, name VARCHAR, status VARCHAR, address VARCHAR, phone VARCHAR,
                    email VARCHAR, logo VARCHAR, ssm_registration_no VARCHAR, old_registration_no VARCHAR, sst_registration_no VARCHAR)
                """);
        jdbc.execute("""
                INSERT INTO companies VALUES (1, 'Cafe', 'ACTIVE', '12 Test Street', '0123456789', 'cafe@example.test',
                    'data:image/png;base64,AAAA', 'SSM1', 'OLD1', 'SST1')
                """);
        jdbc.execute("CREATE TABLE company_groups (id BIGINT, name VARCHAR, status VARCHAR)");
        jdbc.execute("INSERT INTO company_groups VALUES (2, 'Group', 'ACTIVE')");
        jdbc.execute("CREATE TABLE dining_tables (id BIGINT, catalog_id BIGINT, name VARCHAR, status VARCHAR)");
        jdbc.execute("INSERT INTO dining_tables VALUES (10, 1, 'Table 10', 'ACTIVE'), (20, 2, 'Table 20', 'ACTIVE')");
        jdbc.execute("""
                CREATE TABLE pos_table_sessions (id VARCHAR PRIMARY KEY, catalog_id BIGINT, table_id BIGINT,
                    status VARCHAR DEFAULT 'OPEN', version INT DEFAULT 0, closed_at TIMESTAMP)
                """);
        jdbc.execute("""
                CREATE TABLE pos_order_units (id VARCHAR PRIMARY KEY, catalog_id BIGINT, table_id BIGINT,
                    session_id VARCHAR, version INT DEFAULT 0, unit_price DECIMAL(16,2), payment_status VARCHAR DEFAULT 'UNPAID',
                    payment_id VARCHAR, updated_at TIMESTAMP)
                """);
        jdbc.execute("""
                CREATE TABLE pos_payment_methods (id BIGINT, catalog_id BIGINT, name VARCHAR, method_type VARCHAR,
                    display_order INT, active BOOLEAN, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)
                """);
        jdbc.execute("""
                INSERT INTO pos_payment_methods (id, catalog_id, name, method_type, display_order, active)
                VALUES (1, 1, 'Cash', 'CASH', 1, TRUE), (2, 1, 'Card', 'CARD', 2, TRUE)
                """);
        jdbc.execute("""
                CREATE TABLE pos_receipt_daily_sequences (catalog_id BIGINT, receipt_date DATE, last_sequence INT,
                    PRIMARY KEY (catalog_id, receipt_date))
                """);
        jdbc.execute("""
                CREATE TABLE pos_receipt_logos (catalog_id BIGINT, logo_hash BINARY(32), logo VARCHAR,
                    PRIMARY KEY (catalog_id, logo_hash))
                """);
        jdbc.execute("""
                CREATE TABLE pos_payments (id VARCHAR PRIMARY KEY, catalog_id BIGINT, session_id VARCHAR,
                    receipt_profile_snapshot VARCHAR, receipt_logo_hash BINARY(32),
                    request_key VARCHAR, request_fingerprint VARCHAR, receipt_number VARCHAR, total_amount DECIMAL(16,2),
                    table_name VARCHAR, merchant_name VARCHAR, cashier_id VARCHAR, cashier_name VARCHAR,
                    zero_amount_reason VARCHAR, paid_at TIMESTAMP,
                    UNIQUE(catalog_id, request_key), UNIQUE(catalog_id, receipt_number))
                """);
        jdbc.execute("""
                CREATE TABLE pos_payment_tenders (id BIGINT AUTO_INCREMENT PRIMARY KEY, catalog_id BIGINT,
                    payment_id VARCHAR, payment_method_id BIGINT, method_name VARCHAR, method_type VARCHAR,
                    applied_amount DECIMAL(16,2), received_amount DECIMAL(16,2), display_order INT, created_at TIMESTAMP,
                    UNIQUE(catalog_id, payment_id, display_order))
                """);
        jdbc.update("INSERT INTO pos_table_sessions (id, catalog_id, table_id, status) VALUES (?, 1, 10, 'OPEN')", visit.toString());
        jdbc.update("""
                INSERT INTO pos_order_units (id, catalog_id, table_id, session_id, unit_price)
                VALUES (?, 1, 10, ?, 18), (?, 1, 10, NULL, 0)
                """, fish.toString(), visit.toString(), gift.toString());
        service = service(clock);
    }

    @AfterEach void close() { pool.dispose(); }
    @AfterAll static void closeFactory() { FACTORY.close(); }

    private PaymentRequest request(boolean all) {
        var unit = new PaymentRequest.Unit(fish, 0);
        return new PaymentRequest(UUID.randomUUID(), visit, 10L, all ? List.of(unit, new PaymentRequest.Unit(gift, 0)) : List.of(unit),
                new BigDecimal("18"), List.of(new PaymentRequest.Tender(2L, MethodType.CARD, "Card", BigDecimal.TEN, BigDecimal.TEN),
                new PaymentRequest.Tender(1L, MethodType.CASH, "Cash", new BigDecimal("8"), BigDecimal.TEN)), null);
    }

    private PaymentRequest free(UUID key, UUID session, long table, UUID id) {
        return new PaymentRequest(key, session, table, List.of(new PaymentRequest.Unit(id, 0)), BigDecimal.ZERO, List.of(), "Gift");
    }

    private int count(String from) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + from, Integer.class);
    }

    private void conflict(PaymentRequest request) {
        var error = assertThrows(ResponseStatusException.class, () -> service.settle(1L, PaymentCashier.DEMO, request));
        assertEquals(409, error.getStatusCode().value());
    }

    @Test void settlementUsesDatabaseEpochSecondsForEveryWrite() {
        var methods = new PaymentMethodRepository(jdbc);
        var validation = new PaymentValidationService(FACTORY.getValidator(), new PaymentSelectionRepository(jdbc), methods);
        var live = transactional(new PaymentTransactionService(methods, new PaymentRepository(jdbc), validation,
                new TableSessionService(jdbc), new OrderUpdates(socket), "Asia/Kuala_Lumpur"));
        long start = jdbc.queryForObject("SELECT UNIX_TIMESTAMP()", Long.class);
        var paid = live.settle(1L, PaymentCashier.DEMO, request(true));
        long end = jdbc.queryForObject("SELECT UNIX_TIMESTAMP()", Long.class);
        assertTrue(paid.paidAt().getEpochSecond() >= start && paid.paidAt().getEpochSecond() <= end);
        assertEquals(0, paid.paidAt().getNano());
        assertEquals(2, count("pos_order_units WHERE updated_at = (SELECT paid_at FROM pos_payments)"));
        assertEquals(2, count("pos_payment_tenders WHERE created_at = (SELECT paid_at FROM pos_payments)"));
        assertEquals(1, count("pos_table_sessions WHERE closed_at = (SELECT paid_at FROM pos_payments)"));
    }

    @Test void partialCheckoutKeepsFreePortionOpenAndFinalCheckoutClosesVisit() {
        var paid = service.settle(1L, PaymentCashier.DEMO, request(false));
        assertEquals("R202612300001", paid.receiptNumber());
        assertEquals("Cafe", paid.merchantName());
        assertEquals("12 Test Street", paid.profile().address());
        assertEquals("Demo User", paid.cashierName());
        assertEquals("Table 10", paid.tableName());
        assertEquals(new BigDecimal("2.00"), paid.tenders().getLast().changeAmount());
        assertEquals(1, count("pos_table_sessions WHERE status='OPEN'"));
        assertEquals(1, count("pos_order_units WHERE payment_status='UNPAID' AND session_id IS NOT NULL"));
        assertEquals(paid.id(), jdbc.queryForObject("SELECT payment_id FROM pos_order_units WHERE id=?", String.class, fish.toString()));
        var request = free(UUID.randomUUID(), visit, 10, gift);
        var zero = service.settle(1L, PaymentCashier.DEMO, request);
        assertEquals("R202612300002", zero.receiptNumber());
        assertEquals(paid.profile(), zero.profile());
        assertEquals(1, count("pos_receipt_logos"));
        assertTrue(zero.tenders().isEmpty());
        assertEquals("Gift", zero.zeroAmountReason());
        assertEquals(zero, service.settle(1L, PaymentCashier.DEMO, request));
        assertEquals(2, count("pos_order_units WHERE payment_status='PAID' AND version=1 AND updated_at IS NOT NULL"));
        assertEquals(1, count("pos_table_sessions WHERE status='CLOSED' AND version=1 AND closed_at IS NOT NULL"));
        assertEquals(LocalDateTime.ofInstant(zero.paidAt(), ZoneId.of("UTC")),
                jdbc.queryForObject("SELECT closed_at FROM pos_table_sessions", LocalDateTime.class));
        verify(socket, times(2)).changed(1L);
    }

    @Test void methodChangedAfterSelectionCannotReclassifyMoneyAlreadyCollected() {
        var input = request(false);
        var methods = transactional(new PaymentMethodService(new PaymentMethodRepository(jdbc)));
        methods.update(1L, 2L, new PaymentMethodRequest("DuitNow", MethodType.QR));
        conflict(input);
        assertEquals(0, count("pos_payments"));
        assertEquals(0, count("pos_payment_tenders"));
        assertEquals(0, count("pos_receipt_daily_sequences"));
        assertEquals(2, count("pos_order_units WHERE payment_status='UNPAID' AND version=0"));
        assertEquals(1, count("pos_order_units WHERE session_id IS NULL"));
        verifyNoInteractions(socket);
    }

    @Test void legacyFingerprintRequiresOriginalTenderTypes() {
        var session = new UUID(0, 1);
        var portion = new UUID(0, 2);
        jdbc.update("UPDATE pos_table_sessions SET id=?", session.toString());
        jdbc.update("UPDATE pos_order_units SET session_id=?, id=? WHERE id=?",
                session.toString(), portion.toString(), fish.toString());
        var input = new PaymentRequest(UUID.randomUUID(), session, 10L, List.of(new PaymentRequest.Unit(portion, 0)),
                new BigDecimal("18"), request(false).tenders(), null);
        var saved = service.settle(1L, PaymentCashier.DEMO, input);
        jdbc.update("UPDATE pos_payments SET request_fingerprint=? WHERE id=?",
                "cad47bf85530c242c1ba2819ed32630f600cfb4b559701bac097b7b7f9a8851d", saved.id());
        jdbc.update("UPDATE pos_payment_methods SET method_type='QR' WHERE id=2");
        assertEquals(saved.id(), service.settle(1L, PaymentCashier.DEMO, input).id());
        conflict(new PaymentRequest(input.requestKey(), session, 10L, input.units(), input.totalAmount(),
                List.of(new PaymentRequest.Tender(2L, MethodType.QR, "Card", BigDecimal.TEN, BigDecimal.TEN),
                        input.tenders().getLast()), null));
        verify(socket).changed(1L);
    }

    @Test void closedVisitReplayUsesStoredLabelsAndRejectsKeyReuse() {
        var request = request(true);
        var saved = service.settle(1L, PaymentCashier.DEMO, request);
        jdbc.update("UPDATE pos_payment_methods SET active=FALSE, name='Changed'");
        jdbc.update("UPDATE companies SET name='Changed'");
        jdbc.update("UPDATE dining_tables SET name='Changed'");
        var retry = new PaymentRequest(request.requestKey(), visit, 10L, request.units().reversed(),
                new BigDecimal("18.00"), request.tenders(), null);
        assertEquals(saved, service.settle(1L, PaymentCashier.DEMO, retry));
        conflict(new PaymentRequest(request.requestKey(), visit, 10L, request.units(), request.totalAmount(),
                request.tenders().reversed(), null));
        conflict(request(true));
        assertEquals(1, count("pos_payments"));
        assertEquals(2, count("pos_payment_tenders"));
        verify(socket).changed(1L);
    }

    @Test void unreadableProfileDoesNotBlockReceiptOrReplayAndIsNeverRewritten() {
        var input = request(true);
        var paid = service.settle(1L, PaymentCashier.DEMO, input);
        var repository = new PaymentRepository(jdbc);
        for (String snapshot : List.of("{", "null", "{}", "{\"version\":2}", "{\"version\":1.5}",
                "{\"version\":1,\"address\":{}}")) {
            jdbc.update("UPDATE pos_payments SET receipt_profile_snapshot=? WHERE id=?", snapshot, paid.id());
            var receipt = repository.findById(1L, paid.id()).orElseThrow();
            assertNull(receipt.profile());
            assertEquals(paid.totalAmount(), receipt.totalAmount());
            assertEquals(paid.tenders(), receipt.tenders());
            assertEquals(receipt, service.settle(1L, PaymentCashier.DEMO, input));
            assertEquals(snapshot, jdbc.queryForObject("SELECT receipt_profile_snapshot FROM pos_payments", String.class));
        }
        assertEquals(1, count("pos_payments"));
    }

    @Test void legacyReceiptDoesNotInheritCurrentCompanyProfileOnRetry() {
        var input = request(true);
        var paid = service.settle(1L, PaymentCashier.DEMO, input);
        jdbc.update("UPDATE pos_payments SET receipt_profile_snapshot=NULL, receipt_logo_hash=NULL WHERE id=?", paid.id());
        var retry = service.settle(1L, PaymentCashier.DEMO, input);
        assertNull(retry.profile());
        assertEquals(paid.id(), retry.id());
        assertEquals(1, count("pos_payments WHERE receipt_profile_snapshot IS NULL"));
    }

    @Test void failedSessionCloseRollsBackEvenTheAllocatedNumberAndLegacyLinks() {
        jdbc.execute("ALTER TABLE pos_table_sessions ADD CONSTRAINT fail_close CHECK (status='OPEN')");
        var request = request(true);
        assertThrows(DataIntegrityViolationException.class, () -> service.settle(1L, PaymentCashier.DEMO, request));
        assertEquals(0, count("pos_receipt_logos"));
        assertEquals(0, count("pos_payments"));
        assertEquals(0, count("pos_payment_tenders"));
        assertEquals(0, count("pos_receipt_daily_sequences"));
        assertEquals(2, count("pos_order_units WHERE payment_status='UNPAID' AND payment_id IS NULL AND version=0"));
        assertEquals(1, count("pos_order_units WHERE session_id IS NULL"));
        verifyNoInteractions(socket);
        jdbc.execute("ALTER TABLE pos_table_sessions DROP CONSTRAINT fail_close");
        assertEquals("R202612300001", service.settle(1L, PaymentCashier.DEMO, request).receiptNumber());
    }

    @Test void notificationsWaitForTheOutermostCommit() {
        var transaction = new TransactionTemplate(new DataSourceTransactionManager(pool));
        var request = request(true);
        transaction.executeWithoutResult(status -> {
            service.settle(1L, PaymentCashier.DEMO, request);
            assertEquals(1, count("pos_payments"));
            verifyNoInteractions(socket);
            status.setRollbackOnly();
        });
        verifyNoInteractions(socket);
        assertEquals(0, count("pos_payments"));
        assertEquals(1, count("pos_table_sessions WHERE status='OPEN'"));
        transaction.executeWithoutResult(status -> {
            service.settle(1L, PaymentCashier.DEMO, request);
            verifyNoInteractions(socket);
        });
        verify(socket).changed(1L);
    }

    @Test void invalidAndStaleRequestsCannotOpenVisitsOrLinkLegacyUnits() {
        var invalid = new PaymentRequest(UUID.randomUUID(), visit, 10L, List.of(), BigDecimal.ZERO, List.of(), "Gift");
        var error = assertThrows(ResponseStatusException.class, () -> service.settle(1L, PaymentCashier.DEMO, invalid));
        assertEquals(400, error.getStatusCode().value());
        conflict(free(UUID.randomUUID(), UUID.randomUUID(), 10, gift));
        conflict(free(UUID.randomUUID(), visit, 10, fish));
        assertEquals(1, count("pos_table_sessions"));
        assertEquals(1, count("pos_order_units WHERE session_id IS NULL"));
        assertEquals(0, count("pos_receipt_daily_sequences"));
        verifyNoInteractions(socket);
    }

    @Test void malaysiaMidnightChangesReceiptDateWhileStorageAndRetriesStayUtc() {
        var before = service(Clock.offset(clock, java.time.Duration.ofMillis(-1)));
        var first = request(false);
        var paid = before.settle(1L, PaymentCashier.DEMO, first);
        assertEquals("R202612290001", paid.receiptNumber());
        var expected = LocalDateTime.parse("2026-12-29T15:59:59");
        assertEquals(Instant.parse("2026-12-29T15:59:59Z"), paid.paidAt());
        assertTrue(paid.tenders().stream().allMatch(t -> t.createdAt().equals(paid.paidAt())));
        assertEquals(expected, jdbc.queryForObject("SELECT paid_at FROM pos_payments", LocalDateTime.class));
        assertEquals(expected, jdbc.queryForObject("SELECT updated_at FROM pos_order_units WHERE payment_id=?",
                LocalDateTime.class, paid.id()));
        assertEquals(1, count("pos_table_sessions WHERE status='OPEN' AND closed_at IS NULL"));
        assertEquals(List.of(expected, expected),
                jdbc.queryForList("SELECT created_at FROM pos_payment_tenders", LocalDateTime.class));
        var zero = service.settle(1L, PaymentCashier.DEMO, free(UUID.randomUUID(), visit, 10, gift));
        assertEquals("R202612300001", zero.receiptNumber());
        assertEquals(clock.instant(), zero.paidAt());
        assertEquals(LocalDateTime.parse("2026-12-29T16:00:00"),
                jdbc.queryForObject("SELECT paid_at FROM pos_payments WHERE id=?", LocalDateTime.class, zero.id()));
        assertEquals(paid, service.settle(1L, PaymentCashier.DEMO, first));
        assertEquals(LocalDateTime.parse("2026-12-29T16:00:00"),
                jdbc.queryForObject("SELECT closed_at FROM pos_table_sessions", LocalDateTime.class));
        assertEquals(2, count("pos_receipt_daily_sequences WHERE last_sequence=1"));
    }

    @Test void receiptDayFollowsConfiguredOrderZone() {
        var utc = service(clock.withZone(ZoneId.of("UTC")));
        var paid = utc.settle(1L, PaymentCashier.DEMO, request(true));
        assertEquals("R202612290001", paid.receiptNumber());
        assertEquals(LocalDateTime.parse("2026-12-29T16:00:00"),
                jdbc.queryForObject("SELECT paid_at FROM pos_payments", LocalDateTime.class));
    }

    @Test void dailyLimitAndDateRollover() {
        jdbc.update("INSERT INTO pos_receipt_daily_sequences VALUES (1, '2026-12-30', 9998)");
        assertEquals("R202612309999", service.settle(1L, PaymentCashier.DEMO, request(false)).receiptNumber());
        var last = free(UUID.randomUUID(), visit, 10, gift);
        conflict(last);
        assertEquals(1, count("pos_payments"));
        var tomorrow = service(Clock.offset(clock, java.time.Duration.ofDays(1)));
        assertEquals("R202612310001", tomorrow.settle(1L, PaymentCashier.DEMO, last).receiptNumber());
    }

    @Test void catalogScopesKeyCounterAndOwnership() {
        var request = request(true);
        var error = assertThrows(ResponseStatusException.class, () -> service.settle(2L, PaymentCashier.DEMO, request));
        assertEquals(409, error.getStatusCode().value());
        var another = UUID.randomUUID();
        var id = UUID.randomUUID();
        jdbc.update("INSERT INTO pos_table_sessions (id, catalog_id, table_id, status) VALUES (?, 2, 20, 'OPEN')", another.toString());
        jdbc.update("INSERT INTO pos_order_units (id, catalog_id, table_id, session_id, unit_price) VALUES (?, 2, 20, ?, 0)",
                id.toString(), another.toString());
        var first = service.settle(1L, PaymentCashier.DEMO, request);
        var second = service.settle(2L, PaymentCashier.DEMO, free(request.requestKey(), another, 20, id));
        assertEquals(first.receiptNumber(), second.receiptNumber());
        assertEquals("Group", second.merchantName());
        assertNull(second.profile());
        assertNotEquals(first.id(), second.id());
    }

    @Test void contactDetailsStillAvailableBeforeV36() {
        jdbc.execute("ALTER TABLE companies RENAME COLUMN ssm_registration_no TO legacy_ssm");
        var profile = service.settle(1L, PaymentCashier.DEMO, request(true)).profile();
        assertEquals("0123456789", profile.phone());
        assertNull(profile.sstRegistrationNo());
    }

    @Test void paymentWorksWithoutCompanyAddressBeforeV35() {
        jdbc.execute("ALTER TABLE companies RENAME COLUMN address TO legacy_address");
        var input = request(true);
        var saved = service.settle(1L, PaymentCashier.DEMO, input);
        assertNull(saved.profile());
        assertEquals(saved.id(), service.settle(1L, PaymentCashier.DEMO, input).id());
    }

    @Test void concurrentSameKeyReplaysOneReceipt() throws Exception {
        var request = request(true);
        var results = race(request, request);
        assertEquals(results.getFirst(), results.getLast());
        assertInstanceOf(Payment.class, results.getFirst());
    }

    @Test void differentKeysCannotSettleOverlappingSelectionsTwice() throws Exception {
        var results = race(request(true), request(false));
        assertEquals(1, results.stream().filter(Payment.class::isInstance).count());
        assertTrue(results.contains(409));
    }

    @Nested
    class PaymentApi {
        private final PosSessionService posSessions = mock(PosSessionService.class);
        private static final String RUNTIME = "/api/pos-runtime/companies/1/payments";
        private static final String PATH = "/api/companies/1/payments";
        private static final String GROUP = "/api/groups/2/payments";
        private final ObjectMapper mapper = new ObjectMapper();
        private final PaymentMethodRepository methods = spy(new PaymentMethodRepository(jdbc));
        private final TableSessionService sessions = spy(new TableSessionService(jdbc));
        private PaymentService api;
        private MockMvc mvc;

        @BeforeEach void prepareApi() {
            jdbc.execute("ALTER TABLE dining_tables ADD (seats INT DEFAULT 4, shape VARCHAR DEFAULT 'SQUARE')");
            jdbc.execute("CREATE TABLE pos_orders (id VARCHAR, catalog_id BIGINT, order_code VARCHAR)");
            jdbc.execute("INSERT INTO pos_orders VALUES ('order1', 1, '202612300001')");
            jdbc.execute("""
                    ALTER TABLE pos_order_units ADD (order_id VARCHAR DEFAULT 'order1', unit_number BIGINT,
                        item_id BIGINT DEFAULT 7, item_code VARCHAR DEFAULT 'F', item_name VARCHAR DEFAULT 'Fish',
                        item_remark VARCHAR DEFAULT 'Steamed')
                    """);
            jdbc.update("UPDATE pos_order_units SET unit_number=1 WHERE id=?", fish.toString());
            jdbc.update("UPDATE pos_order_units SET unit_number=2, item_name='Gift' WHERE id=?", gift.toString());
            jdbc.execute("""
                    CREATE TABLE pos_order_unit_options (id BIGINT, catalog_id BIGINT, unit_id VARCHAR, class_id BIGINT,
                        option_id BIGINT, option_item_id BIGINT, class_name VARCHAR, option_name VARCHAR,
                        pricing_mode VARCHAR, price DECIMAL(16,2))
                    """);
            jdbc.update("""
                    INSERT INTO pos_order_unit_options VALUES
                    (1, 1, ?, 1, 1, NULL, 'Spice', 'Mild', 'INCLUDED', 0),
                    (2, 1, ?, 2, 2, 8, 'Extra', 'Rice', 'ADDITIONAL_PRICE', 2)
                    """, fish.toString(), fish.toString());
            configureApi(service);
        }

        private void configureApi(PaymentTransactionService transactions) {
            var catalogs = transactional(new PosCatalogService(new PosCatalogRepository(jdbc)));
            var selections = new PaymentSelectionRepository(jdbc);
            var checkouts = transactional(new CheckoutTransactions(catalogs, new DiningTableService(jdbc), sessions, methods, selections));
            api = transactional(new PaymentService(checkouts, selections, new PaymentRepository(jdbc), transactions));
            var history = transactional(new PaymentHistoryService(catalogs, new PaymentHistoryRepository(jdbc), transactions.orderTimeZone()));
            mvc = MockMvcBuilders.standaloneSetup(new PaymentController(catalogs, api, history))
                    .addFilters(new PosRuntimeFilter(posSessions, catalogs)).build();
        }

        @Test void runtimeReceiptKeepsOriginalCashierAndRejectsAnotherAccount() throws Exception {
            var input = request(true);
            var body = mapper.writeValueAsString(input);
            String lookup = RUNTIME + "/by-request/" + input.requestKey();
            when(posSessions.authenticate(any(), anyBoolean())).thenReturn(new PosSessionService.Actor(7L, 1L, "Lee"));
            mvc.perform(post(RUNTIME + "/checkout/10")).andExpect(status().isOk());
            mvc.perform(post(RUNTIME).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.cashierName").value("Lee"));
            verify(posSessions, times(2)).authenticate(any(), eq(true));
            assertEquals("pos:7", jdbc.queryForObject("SELECT cashier_id FROM pos_payments", String.class));

            when(posSessions.authenticate(any(), anyBoolean())).thenReturn(new PosSessionService.Actor(7L, 1L, "Renamed"));
            mvc.perform(post(RUNTIME).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.cashierName").value("Lee"));
            mvc.perform(get(lookup)).andExpect(status().isOk()).andExpect(jsonPath("$.cashierName").value("Lee"));
            mvc.perform(get(RUNTIME)).andExpect(status().isForbidden());
            when(posSessions.authenticate(any(), anyBoolean())).thenReturn(new PosSessionService.Actor(8L, 1L, "Sam"));
            mvc.perform(post(RUNTIME).header("X-POS-Expected-Cashier", "pos:7")
                    .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
            mvc.perform(get(lookup)).andExpect(status().isForbidden());
            mvc.perform(post(RUNTIME).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM pos_payments", Integer.class));
        }

        @Test void runtimeNeverFallsBackToDemoWhenSessionOrCatalogIsInvalid() throws Exception {
            when(posSessions.authenticate(any(), eq(true)))
                    .thenThrow(new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED))
                    .thenReturn(new PosSessionService.Actor(7L, 2L, "Lee"));
            var body = mapper.writeValueAsString(request(true));
            mvc.perform(post(RUNTIME).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
            mvc.perform(post(RUNTIME).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
            assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM pos_payments", Integer.class));
        }

        private void historyFixtures() {
            jdbc.update("""
                    INSERT INTO pos_payments (id,catalog_id,receipt_number,total_amount,paid_at) VALUES
                      ('a',1,'R202612300001',18,'2026-12-29 16:00:00'),
                      ('b',1,'R202612300002',0,'2026-12-29 16:00:00'),
                      ('c',1,'R202612310001',5,'2026-12-30 16:00:00'),
                      ('d',2,'R202612300001',50,'2026-12-29 16:00:00')
                    """);
            jdbc.update("""
                    INSERT INTO pos_payment_tenders
                      (catalog_id,payment_id,payment_method_id,method_name,method_type,applied_amount,received_amount,display_order)
                    VALUES (1,'a',1,'Cash','CASH',3,3,1),(1,'a',2,'Card','CARD',10,10,2),
                           (1,'a',1,'Cash','CASH',5,7,3),(1,'c',2,'Card','CARD',5,5,1),(2,'d',3,'QR','QR',50,50,1)
                    """);
            jdbc.update("UPDATE pos_order_units SET payment_id='a', payment_status='PAID', item_name='Fish 100%'");
        }

        @Test void historyCountsOnlyMatchedTenderAmountsAndKeepsTheWholeReceipt() throws Exception {
            historyFixtures();
            jdbc.update("UPDATE pos_payment_methods SET active=FALSE, name='Renamed' WHERE id=1");
            mvc.perform(get(PATH).param("paymentMethodId", "1").param("keyword", " fish ").param("size", "1"))
                    .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.totalCount").value(1)).andExpect(jsonPath("$.totalAmount").value(8))
                    .andExpect(jsonPath("$.items[0].totalAmount").value(18))
                    .andExpect(jsonPath("$.items[0].matchedAmount").value(8))
                    .andExpect(jsonPath("$.items[0].tenders.length()").value(3))
                    .andExpect(jsonPath("$.items[0].tenders[0].methodName").value("Cash"))
                    .andExpect(jsonPath("$.items[0].tenders[2].changeAmount").value(2));
        }

        @Test void historyUsesLocalDatesAndStablePagesIncludingFreeReceipts() throws Exception {
            historyFixtures();
            for (int page = 1; page <= 3; page++) {
                var result = mvc.perform(get(PATH).param("dateFrom", "2026-12-30").param("dateTo", "2026-12-30")
                                .param("page", String.valueOf(page)).param("size", "1"))
                        .andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(2))
                        .andExpect(jsonPath("$.totalAmount").value(18));
                if (page == 1) result.andExpect(jsonPath("$.items[0].paymentId").value("b"))
                        .andExpect(jsonPath("$.items[0].tenders").isEmpty());
                if (page == 2) result.andExpect(jsonPath("$.items[0].paymentId").value("a"));
                result.andExpect(jsonPath("$.timeZone").value("Asia/Kuala_Lumpur"));
                if (page == 3) result.andExpect(jsonPath("$.items").isEmpty());
            }
        }

        @Test void historyAndReceiptFollowConfiguredUtcAtMalaysiaMidnight() throws Exception {
            configureApi(service(clock.withZone(ZoneId.of("UTC"))));
            var receipt = api.settle(1L, PaymentCashier.DEMO, request(false));
            assertEquals("UTC", receipt.timeZone());
            mvc.perform(get(PATH).param("dateFrom", "2026-12-29").param("dateTo", "2026-12-29"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.timeZone").value("UTC"))
                    .andExpect(jsonPath("$.totalCount").value(1))
                    .andExpect(jsonPath("$.items[0].paymentId").value(receipt.paymentId()));
        }

        @Test void historyHandlesTenThousandReceiptsWithIndexedFilters() {
            jdbc.execute("CREATE INDEX idx_payment_history ON pos_payments(catalog_id, paid_at, id)");
            jdbc.execute("CREATE INDEX idx_unit_payment ON pos_order_units(catalog_id, payment_id)");
            jdbc.execute("CREATE INDEX idx_tender_method ON pos_payment_tenders(catalog_id, payment_method_id, payment_id)");
            jdbc.execute("""
                    INSERT INTO pos_payments (id,catalog_id,receipt_number,total_amount,paid_at)
                    SELECT CONCAT('p',x),1,CONCAT('R',x),3,DATEADD('MINUTE',x,TIMESTAMP '2026-12-01 00:00:00')
                    FROM SYSTEM_RANGE(1,10000)
                    """);
            jdbc.execute("""
                    INSERT INTO pos_order_units (id,catalog_id,payment_id,payment_status,item_name,order_id)
                    SELECT id,1,id,'PAID',CASE WHEN id='p10' THEN 'Tea' ELSE 'Coffee' END,'order1' FROM pos_payments
                    """);
            jdbc.execute("""
                    INSERT INTO pos_payment_tenders
                    (catalog_id,payment_id,payment_method_id,method_name,method_type,applied_amount,received_amount,display_order)
                    SELECT 1,id,1,'Cash','CASH',2,2,1 FROM pos_payments
                    UNION ALL SELECT 1,id,2,'Card','CARD',1,1,2 FROM pos_payments
                    """);
            var repo = new PaymentHistoryRepository(jdbc);
            for (var scenario : List.of("today", "keyword", "method", "mixed", "lastPage")) {
                long start = System.nanoTime();
                var page = repo.list(1L, scenario.equals("keyword") ? "tea" : "",
                        scenario.equals("today") ? LocalDateTime.parse("2026-12-07T00:00:00") : null, null,
                        scenario.equals("method") ? 1L : null, scenario.equals("mixed") ? PaymentHistoryService.Kind.MIXED : null,
                        scenario.equals("lastPage") ? 2000 : 1, 5, "UTC");
                System.out.printf("History H2 %s: %d ms%n", scenario, (System.nanoTime() - start) / 1_000_000);
                int count = scenario.equals("today") ? 1361 : scenario.equals("keyword") ? 1 : 10000;
                assertEquals(count, page.totalCount());
                assertEquals(Math.min(5, count), page.items().size());
                assertEquals(count * (scenario.equals("method") ? 2 : 3), page.totalAmount().intValueExact());
            }
        }

        @Test void historySearchIsLiteralAndScopedToOwner() throws Exception {
            historyFixtures();
            jdbc.update("UPDATE pos_orders SET order_code='202612290099' WHERE catalog_id=1");
            for (String keyword : List.of("r202612300001", "202612290099", "%")) {
                mvc.perform(get(PATH).param("keyword", keyword)).andExpect(status().isOk())
                        .andExpect(jsonPath("$.totalCount").value(1)).andExpect(jsonPath("$.items[0].paymentId").value("a"));
            }
            mvc.perform(get(GROUP)).andExpect(status().isOk()).andExpect(jsonPath("$.totalCount").value(1))
                    .andExpect(jsonPath("$.totalAmount").value(50));
            mvc.perform(get(PATH).param("paymentMethodId", "3")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalAmount").value(0)).andExpect(jsonPath("$.items").isEmpty());
            mvc.perform(get("/api/companies/99/payments")).andExpect(status().isNotFound());
        }

        @Test void historyFiltersFreeAndMixedBeforePagination() throws Exception {
            historyFixtures();
            mvc.perform(get(PATH).param("kind", "FREE").param("size", "1")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalCount").value(1)).andExpect(jsonPath("$.items[0].paymentId").value("b"));
            mvc.perform(get(PATH).param("kind", "MIXED").param("size", "1")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalCount").value(1)).andExpect(jsonPath("$.totalAmount").value(18));
            jdbc.update("UPDATE pos_payment_tenders SET payment_method_id=1 WHERE payment_id='a'");
            mvc.perform(get(PATH).param("kind", "MIXED")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalCount").value(0));
            mvc.perform(get(PATH).param("kind", "UNKNOWN")).andExpect(status().isBadRequest());
        }

        @Test void historyRejectsInvalidFilters() throws Exception {
            for (var query : List.of("page=0", "size=0", "size=101", "paymentMethodId=-1", "dateTo=bad",
                    "dateFrom=2026-12-31&dateTo=2026-12-30", "keyword=" + "x".repeat(256))) {
                mvc.perform(get(PATH + "?" + query)).andExpect(status().isBadRequest());
            }
        }

        private PaymentRequest bulkRequest(int portions, int payments) {
            var units = IntStream.rangeClosed(1, portions)
                    .mapToObj(i -> new PaymentRequest.Unit(new UUID(0, i), 0)).toList();
            var amount = BigDecimal.valueOf(20);
            var cash = new PaymentRequest.Tender(1L, MethodType.CASH, "Cash", amount, amount);
            return new PaymentRequest(UUID.randomUUID(), visit, 10L, units, amount.multiply(BigDecimal.valueOf(payments)),
                    Collections.nCopies(payments, cash), null);
        }

        @Test void maximumCheckoutAcrossOrdersCanBeRetriedWithoutDuplicateSettlement() throws Exception {
            var request = bulkRequest(1000, 50);
            jdbc.execute("INSERT INTO pos_orders VALUES ('order2', 1, '202612300002'), ('order3', 1, '202612300003')");
            jdbc.batchUpdate("""
                    INSERT INTO pos_order_units (id, catalog_id, table_id, session_id, unit_price, order_id, unit_number)
                    VALUES (?, 1, 10, ?, 1, ?, ?)
                    """, IntStream.range(0, 1000).mapToObj(i -> new Object[]{request.units().get(i).id().toString(),
                    visit.toString(), i < 500 ? "order2" : "order3", i + 3}).toList());
            String body = mapper.writeValueAsString(request);
            for (int attempt = 0; attempt < 2; attempt++) {
                mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body))
                        .andExpect(status().isOk()).andExpect(jsonPath("$.units.length()").value(1000))
                        .andExpect(jsonPath("$.tenders.length()").value(50))
                        .andExpect(jsonPath("$.totalAmount").value(1000.0));
            }
            assertEquals(1, count("pos_payments"));
            assertEquals(50, count("pos_payment_tenders"));
            assertEquals(1000, count("pos_order_units WHERE payment_status='PAID'"));
            assertEquals(2, count("pos_order_units WHERE payment_status='UNPAID'"));
            verify(socket).changed(1L);
        }

        @Test void oversizedCheckoutsAreRejectedBeforeSettlement() throws Exception {
            for (var input : List.of(bulkRequest(1001, 1), bulkRequest(1, 51))) {
                mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(input)))
                        .andExpect(status().isBadRequest());
                var error = assertThrows(ResponseStatusException.class, () -> service.settle(1L, PaymentCashier.DEMO, input));
                assertEquals(400, error.getStatusCode().value());
            }
            assertEquals(0, count("pos_payments"));
            assertEquals(0, count("pos_payment_tenders"));
            assertEquals(0, count("pos_receipt_daily_sequences"));
            assertEquals(2, count("pos_order_units WHERE payment_status='UNPAID' AND version=0"));
            verifyNoInteractions(socket);
        }

        @Test void checkoutUsesOneReadSnapshotAndOnlyLegacyOrdersNeedASeparateWrite() throws Exception {
            var events = new ArrayList<String>();
            manager.addListener(new TransactionExecutionListener() {
                @Override public void afterBegin(TransactionExecution tx, Throwable failure) {
                    events.add(tx.isReadOnly() ? "read" : "write");
                }

                @Override public void afterCommit(TransactionExecution tx, Throwable failure) {
                    events.add("commit");
                }
            });

            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isOk());
            assertEquals(List.of("read", "commit", "write", "commit"), events);
            events.clear();
            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isOk());
            assertEquals(List.of("read", "commit"), events);
            events.clear();
            mvc.perform(post(GROUP + "/checkout/20")).andExpect(status().isOk());
            assertEquals(List.of("read", "commit"), events);
            verify(methods).lockCatalog(1L);
            verify(methods, never()).lockCatalog(2L);
        }

        @Test void linkedAndEmptyTablesCanOpenWhileAnotherWriterHoldsCatalogLock() throws Exception {
            jdbc.update("UPDATE pos_order_units SET session_id=?", visit.toString());
            jdbc.update("INSERT INTO dining_tables (id,catalog_id,name,status) VALUES(11,1,'B','ACTIVE')");
            var tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
            try (var worker = Executors.newSingleThreadExecutor()) {
                tx.executeWithoutResult(status -> {
                    assertTrue(new PaymentMethodRepository(jdbc).lockCatalog(1L));
                    var read = worker.submit(() -> {
                        var linked = api.checkout("companies", 1L, 10L);
                        assertEquals(visit.toString(), linked.sessionId());
                        assertEquals(2, linked.units().size());
                        assertEquals(new BigDecimal("18.00"), linked.totalAmount());
                        assertNull(api.checkout("companies", 1L, 11L).sessionId());
                    });
                    assertDoesNotThrow(() -> { read.get(5, TimeUnit.SECONDS); });
                });
            }
            verify(methods, never()).lockCatalog(anyLong());
            verify(sessions, never()).attachUnpaid(anyLong(), anyLong());
            assertEquals(1, count("pos_table_sessions"));
        }

        @Test void legacyCheckoutRechecksAfterWaitingForTheCatalogLock() throws Exception {
            var waiting = new CountDownLatch(1);
            doAnswer(call -> {
                waiting.countDown();
                return call.callRealMethod();
            }).when(methods).lockCatalog(1L);
            var tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
            try (var worker = Executors.newSingleThreadExecutor()) {
                var pending = tx.execute(status -> {
                    assertTrue(new PaymentMethodRepository(jdbc).lockCatalog(1L));
                    var read = worker.submit(() -> api.checkout("companies", 1L, 10L));
                    assertTrue(assertDoesNotThrow(() -> waiting.await(5, TimeUnit.SECONDS)));
                    service.settle(1L, PaymentCashier.DEMO, request(true));
                    return read;
                });
                var empty = pending.get(5, TimeUnit.SECONDS);
                assertNull(empty.sessionId());
                assertTrue(empty.units().isEmpty());
            }
            assertEquals(0, count("pos_table_sessions WHERE status='OPEN'"));
        }

        @Test void concurrentLegacyCheckoutsLinkOnceAndShareOneVisit() throws Exception {
            jdbc.update("UPDATE pos_order_units SET session_id=NULL");
            jdbc.update("DELETE FROM pos_table_sessions");
            var bothRead = new CyclicBarrier(2);
            doAnswer(call -> {
                bothRead.await(5, TimeUnit.SECONDS);
                return call.callRealMethod();
            }).when(methods).lockCatalog(1L);
            try (var workers = Executors.newFixedThreadPool(2)) {
                var a = workers.submit(() -> api.checkout("companies", 1L, 10L));
                var b = workers.submit(() -> api.checkout("companies", 1L, 10L));
                var checkout = a.get(10, TimeUnit.SECONDS);
                assertEquals(checkout, b.get(10, TimeUnit.SECONDS));
                assertNotNull(checkout.sessionId());
                assertEquals(2, checkout.units().size());
            }
            verify(sessions).attachUnpaid(1L, 10L);
            assertEquals(1, count("pos_table_sessions"));
        }

        @Test void mixedLegacyAndLinkedPortionsAreNeverPartiallyDisplayed() {
            var checkout = api.checkout("companies", 1L, 10L);
            assertEquals(visit.toString(), checkout.sessionId());
            assertEquals(2, checkout.units().size());
            assertEquals(checkout, api.checkout("companies", 1L, 10L));
            verify(methods).lockCatalog(1L);
            verify(sessions).attachUnpaid(1L, 10L);
            jdbc.update("UPDATE pos_table_sessions SET status='CLOSED'");
            var error = assertThrows(ResponseStatusException.class, () -> api.checkout("companies", 1L, 10L));
            assertEquals(409, error.getStatusCode().value());
        }

        @Test void settlementStillWaitsAndRevalidatesAfterAnotherWriterCommits() throws Exception {
            var waiting = new CountDownLatch(1);
            doAnswer(call -> {
                waiting.countDown();
                return call.callRealMethod();
            }).when(methods).lockCatalog(1L);
            var validation = new PaymentValidationService(FACTORY.getValidator(), new PaymentSelectionRepository(jdbc), methods);
            var writer = transactional(new PaymentTransactionService(methods, new PaymentRepository(jdbc), validation,
                    sessions, new OrderUpdates(socket), clock.getZone().getId()));
            var input = request(true);
            var tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
            try (var worker = Executors.newSingleThreadExecutor()) {
                var pending = tx.execute(status -> {
                    assertTrue(new PaymentMethodRepository(jdbc).lockCatalog(1L));
                    var attempt = worker.submit(() -> assertThrows(ResponseStatusException.class, () -> writer.settle(1L, PaymentCashier.DEMO, input)));
                    assertTrue(assertDoesNotThrow(() -> waiting.await(5, TimeUnit.SECONDS)));
                    jdbc.update("UPDATE pos_order_units SET version=version+1 WHERE id=?", fish.toString());
                    return attempt;
                });
                assertEquals(409, pending.get(5, TimeUnit.SECONDS).getStatusCode().value());
            }
            assertEquals(0, count("pos_payments"));
            verifyNoInteractions(socket);
        }

        @Test void legacyCheckoutReusesVisitAndDoesNotDoubleCountOptions() throws Exception {
            jdbc.update("UPDATE pos_order_units SET session_id=NULL");
            jdbc.update("DELETE FROM pos_table_sessions");
            var response = mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.units.length()").value(2))
                    .andExpect(jsonPath("$.units[0].options.length()").value(2))
                    .andExpect(jsonPath("$.units[0].version").value(0))
                    .andExpect(jsonPath("$.totalAmount").value(18.0))
                    .andReturn().getResponse().getContentAsString();
            var id = mapper.readTree(response).get("sessionId").asString();
            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.sessionId").value(id));
            assertEquals(1, count("pos_table_sessions"));
            assertEquals(2, count("pos_order_units WHERE session_id IS NOT NULL"));
            assertEquals(0, count("pos_payments"));
        }

        @Test void methodAuditTimesAreReadAsUtcRegardlessOfJvmZone() throws Exception {
            jdbc.update("""
                    UPDATE pos_payment_methods SET created_at='2026-12-29 15:59:59',
                        updated_at='2026-12-29 16:00:00' WHERE id=1
                    """);
            var catalogs = new PosCatalogService(new PosCatalogRepository(jdbc));
            var service = new PaymentMethodService(methods);
            var controller = new PaymentMethodController(catalogs, service, new PaymentMethodReadService(catalogs, service));
            MockMvcBuilders.standaloneSetup(controller).build()
                    .perform(get("/api/companies/1/payment-methods/1"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.createdAt").value("2026-12-29T15:59:59Z"))
                    .andExpect(jsonPath("$.updatedAt").value("2026-12-29T16:00:00Z"));
        }

        @Test void settlementReplayAndLookupsReturnTheSameReceipt() throws Exception {
            var input = request(false);
            String body = mapper.writeValueAsString(input);
            var response = mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.requestFingerprint").doesNotExist())
                    .andExpect(jsonPath("$.paidAt").value("2026-12-29T16:00:00Z"))
                    .andExpect(jsonPath("$.timeZone").value("Asia/Kuala_Lumpur"))
                    .andExpect(jsonPath("$.receiptNumber").value("R202612300001"))
                    .andExpect(jsonPath("$.outletAddress").value("12 Test Street"))
                    .andExpect(jsonPath("$.profile.ssmRegistrationNo").value("SSM1"))
                    .andExpect(jsonPath("$.profile.oldRegistrationNo").value("OLD1"))
                    .andExpect(jsonPath("$.profile.sstRegistrationNo").value("SST1"))
                    .andExpect(jsonPath("$.profile.phone").value("0123456789"))
                    .andExpect(jsonPath("$.profile.email").value("cafe@example.test"))
                    .andExpect(jsonPath("$.profile.logo").value("data:image/png;base64,AAAA"))
                    .andExpect(jsonPath("$.totalAmount").value(18.0))
                    .andExpect(jsonPath("$.receivedAmount").value(20.0))
                    .andExpect(jsonPath("$.changeAmount").value(2.0))
                    .andExpect(jsonPath("$.units.length()").value(1))
                    .andExpect(jsonPath("$.units[0].remark").value("Steamed"))
                    .andExpect(jsonPath("$.units[0].options[1].name").value("Rice"))
                    .andExpect(jsonPath("$.tenders[0].methodName").value("Card"))
                    .andReturn().getResponse().getContentAsString();
            String id = mapper.readTree(response).get("paymentId").asString();
            jdbc.update("UPDATE pos_payment_methods SET name='Renamed', active=FALSE");
            jdbc.update("UPDATE dining_tables SET name='New table'");
            jdbc.update("UPDATE companies SET address='New address', sst_registration_no=NULL, logo='data:image/png;base64,BBBB'");
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk()).andExpect(content().string(response));
            for (var path : List.of("/" + id, "/by-request/" + input.requestKey())) {
                mvc.perform(get(PATH + path)).andExpect(status().isOk()).andExpect(content().string(response));
                mvc.perform(get(GROUP + path)).andExpect(status().isNotFound())
                        .andExpect(header().string("Cache-Control", "no-store"));
            }
            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.units.length()").value(1))
                    .andExpect(jsonPath("$.units[0].name").value("Gift"));
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON)
                    .content(mapper.writeValueAsString(free(UUID.randomUUID(), visit, 10, gift))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.zeroAmountReason").value("Gift"))
                    .andExpect(jsonPath("$.profile.address").value("New address"))
                    .andExpect(jsonPath("$.profile.logo").value("data:image/png;base64,BBBB"))
                    .andExpect(jsonPath("$.tenders").isEmpty()).andExpect(jsonPath("$.changeAmount").value(0.0));
            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.units").isEmpty()).andExpect(jsonPath("$.sessionId").doesNotExist());
            assertEquals(0, count("pos_table_sessions WHERE status='OPEN'"));
            verify(socket, times(2)).changed(1L);
        }

        @Test void invalidRequestsWrongOwnerAndUnavailableTablesCannotWrite() throws Exception {
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
            mvc.perform(get(PATH + "/by-request/not-a-uuid")).andExpect(status().isBadRequest());
            mvc.perform(post(PATH + "/checkout/0")).andExpect(status().isBadRequest());
            mvc.perform(post(GROUP + "/checkout/10")).andExpect(status().isNotFound());
            mvc.perform(post(GROUP + "/checkout/20")).andExpect(status().isOk()).andExpect(jsonPath("$.units").isEmpty());
            mvc.perform(post(GROUP).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(request(true))))
                    .andExpect(status().isConflict());
            jdbc.update("UPDATE dining_tables SET status='INACTIVE'");
            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isConflict());
            assertEquals(0, count("pos_payments"));
            assertEquals(1, count("pos_table_sessions"));
            verifyNoInteractions(socket);
        }

        @Test void checkoutWithoutSessionColumnReturnsUnavailableAndLeavesOrdersUntouched() throws Exception {
            jdbc.execute("ALTER TABLE pos_order_units RENAME COLUMN session_id TO unused_session");
            mvc.perform(post(PATH + "/checkout/10")).andExpect(status().isServiceUnavailable())
                    .andExpect(header().string("Cache-Control", "no-store"));
            assertEquals(2, count("pos_order_units WHERE payment_status='UNPAID' AND version=0"));
            assertEquals(0, count("pos_payments"));
            verifyNoInteractions(socket);
        }

        @Test void incompleteReceiptRollsBackSettlementBeforeNotification() throws Exception {
            jdbc.update("UPDATE pos_order_units SET order_id='missing' WHERE id=?", gift.toString());
            var input = request(true);
            String body = mapper.writeValueAsString(input);
            var error = assertThrows(jakarta.servlet.ServletException.class, () ->
                    mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body)));
            assertInstanceOf(IllegalStateException.class, error.getCause());
            assertEquals(0, count("pos_payments"));
            assertEquals(0, count("pos_payment_tenders"));
            assertEquals(0, count("pos_receipt_daily_sequences"));
            assertEquals(1, count("pos_table_sessions WHERE status='OPEN'"));
            assertEquals(2, count("pos_order_units WHERE payment_status='UNPAID' AND payment_id IS NULL"));
            verifyNoInteractions(socket);
        }

        @Test void sameKeyWithChangedSelectionIsRejected() throws Exception {
            var input = request(true);
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(input)))
                    .andExpect(status().isOk());
            var changed = new PaymentRequest(input.requestKey(), visit, 10L, request(false).units(),
                    input.totalAmount(), input.tenders(), null);
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(changed)))
                    .andExpect(status().isConflict());
            assertEquals(1, count("pos_payments"));
            verify(socket).changed(1L);
        }

        @Test void expectedTypeAndNameAreRequiredOnEveryNewTender() throws Exception {
            var body = mapper.writeValueAsString(request(true));
            for (String invalid : List.of(body.replace("\"expectedMethodType\":\"CARD\",", ""),
                    body.replace("\"expectedMethodName\":\"Cash\",", ""),
                    body.replace("\"Cash\"", "\"  \""), body.replace("Cash", "x".repeat(101)),
                    body.replace("\"CASH\"", "null"), body.replace("\"CASH\"", "\"UNKNOWN\""),
                    body.replace("\"CARD\"", "1"))) {
                mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(invalid))
                        .andExpect(status().isBadRequest());
            }
            assertEquals(0, count("pos_payments"));
            verifyNoInteractions(socket);
        }

        @Test void checkEveryTenderBeforePaymentButReplayFromSnapshots() throws Exception {
            var body = mapper.writeValueAsString(request(true));
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body.replace("\"CASH\"", "\"CARD\"")))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.detail").value("Payment method type changed. Check any money already collected before retrying."));
            assertEquals(0, count("pos_payments"));
            jdbc.update("UPDATE pos_payment_methods SET name='Credit card' WHERE id=2");
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isConflict());
            assertEquals(0, count("pos_payments"));
            assertEquals(0, count("pos_payment_tenders"));
            verifyNoInteractions(socket);
            var confirmed = body.replace("Card", "Credit card");
            var receipt = mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(confirmed))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.tenders[0].methodName").value("Credit card"))
                    .andExpect(jsonPath("$.tenders[0].methodType").value("CARD"))
                    .andReturn().getResponse().getContentAsString();
            jdbc.update("UPDATE pos_payment_methods SET method_type='QR', name='Renamed' WHERE id=2");
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(confirmed))
                    .andExpect(status().isOk()).andExpect(content().string(receipt));
            var legacy = confirmed.replace("\"expectedMethodName\":\"Credit card\",", "")
                    .replace("\"expectedMethodName\":\"Cash\",", "");
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(legacy))
                    .andExpect(status().isOk()).andExpect(content().string(receipt));
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(confirmed.replace("Cash", "Petty cash")))
                    .andExpect(status().isConflict());
            mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(confirmed.replace("\"CARD\"", "\"QR\"")))
                    .andExpect(status().isConflict());
            assertEquals(1, count("pos_payments"));
            verify(socket).changed(1L);
        }
    }

    private List<Object> race(PaymentRequest first, PaymentRequest second) throws Exception {
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var futures = List.of(first, second).stream().map(request -> pool.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                try {
                    return (Object) service.settle(1L, PaymentCashier.DEMO, request);
                } catch (ResponseStatusException ex) {
                    return ex.getStatusCode().value();
                }
            })).toList();
            var results = List.of(futures.getFirst().get(10, TimeUnit.SECONDS), futures.getLast().get(10, TimeUnit.SECONDS));
            assertEquals(1, count("pos_payments"));
            assertEquals(2, count("pos_payment_tenders"));
            assertEquals(1, count("pos_receipt_daily_sequences WHERE last_sequence=1"));
            verify(socket).changed(1L);
            return results;
        }
    }
}
