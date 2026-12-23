package com.aiosnova.possystem.order;

import static org.junit.jupiter.api.Assertions.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

class OrderNumbersTest {
    OrderNumbers numbers(JdbcTemplate jdbc, String day) {
        return new OrderNumbers(jdbc, Clock.fixed(Instant.parse(day + "T04:00:00Z"), ZoneOffset.ofHours(8)));
    }
    @Test void backfillsHistoricalDatesAndContinuesEachDayWithoutChangingIds() {
        var pool = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
        try {
            var jdbc = new JdbcTemplate(pool);
            jdbc.execute("CREATE TABLE pos_orders (id VARCHAR(36) PRIMARY KEY, order_number BIGINT AUTO_INCREMENT UNIQUE, created_at TIMESTAMP)");
            jdbc.update("INSERT INTO pos_orders (id, created_at) VALUES ('old-a','2026-12-21 09:00:00'), ('old-b','2026-12-21 10:00:00'), ('old-c','2026-12-20 09:00:00')");
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/V17__add_daily_order_numbers.sql")).execute(pool);
            assertEquals("202612210001", jdbc.queryForObject("SELECT order_code FROM pos_orders WHERE id='old-a'", String.class));
            assertEquals("202612210002", jdbc.queryForObject("SELECT order_code FROM pos_orders WHERE id='old-b'", String.class));
            assertEquals("202612200001", jdbc.queryForObject("SELECT order_code FROM pos_orders WHERE id='old-c'", String.class));
            var tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
            assertEquals("202612210003", tx.execute(status -> numbers(jdbc, "2026-12-21").next()));
            assertEquals("202612220001", tx.execute(status -> numbers(jdbc, "2026-12-22").next()));
            assertEquals("202612220002", tx.execute(status -> numbers(jdbc, "2026-12-22").next()));
            jdbc.update("UPDATE pos_order_daily_sequences SET last_sequence=9999 WHERE order_date='2026-12-22'");
            assertThrows(org.springframework.web.server.ResponseStatusException.class,
                    () -> tx.execute(status -> numbers(jdbc, "2026-12-22").next()));
        } finally { pool.dispose(); }
    }
    @Test void concurrentAllocationsAreUniqueAndRollbackDoesNotConsumeANumber() throws Exception {
        var pool = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
        var executor = Executors.newFixedThreadPool(2);
        try {
            var jdbc = new JdbcTemplate(pool);
            jdbc.execute("CREATE TABLE pos_order_daily_sequences (order_date DATE PRIMARY KEY, last_sequence INT)");
            var tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
            var numbers = numbers(jdbc, "2026-12-21");
            var first = executor.submit(() -> tx.execute(status -> numbers.next()));
            var second = executor.submit(() -> tx.execute(status -> numbers.next()));
            assertEquals(Set.of("202612210001", "202612210002"), Set.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS)));
            tx.executeWithoutResult(status -> { numbers.next(); status.setRollbackOnly(); });
            assertEquals("202612210003", tx.execute(status -> numbers.next()));
        } finally { executor.shutdownNow(); pool.dispose(); }
    }
}
