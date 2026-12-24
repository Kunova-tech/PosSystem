package com.aiosnova.possystem.table;

import java.util.List;
import java.util.UUID;
import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class TablePositionsTest {
    @Test void positionsPersistResetAndStayWithinCatalog() {
        var ds = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
        var jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE TABLE pos_catalogs (id BIGINT PRIMARY KEY)");
        jdbc.execute("CREATE TABLE dining_tables (id BIGINT PRIMARY KEY, catalog_id BIGINT, name VARCHAR(80), seats INT, status VARCHAR(8), shape VARCHAR(8))");
        new org.springframework.jdbc.datasource.init.ResourceDatabasePopulator(new org.springframework.core.io.ClassPathResource("db/migration/V22__add_table_positions.sql")).execute(ds);
        jdbc.update("INSERT INTO pos_catalogs VALUES (1), (2)");
        jdbc.update("INSERT INTO dining_tables (id,catalog_id,name,seats,status,shape) VALUES (10,1,'A',4,'ACTIVE','SQUARE'),(20,2,'B',4,'ACTIVE','ROUND')");
        var service = new DiningTableService(jdbc);
        var tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
        var point = new DiningTableService.Position(10L, .5, 120.0);
        tx.execute(status -> service.savePositions(1L, List.of(point)));
        assertEquals(List.of(point), new DiningTableService(jdbc).positions(1L));
        assertTrue(service.positions(2L).isEmpty());
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.savePositions(1L, List.of(new DiningTableService.Position(20L, .4, 0.0)))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.savePositions(1L, List.of(new DiningTableService.Position(10L, Double.NaN, 0.0)))));
        assertThrows(ResponseStatusException.class, () -> tx.execute(status -> service.savePositions(1L, List.of(point, point))));
        assertEquals(List.of(point), service.positions(1L));
        tx.execute(status -> service.savePositions(1L, List.of()));
        assertTrue(service.positions(1L).isEmpty());
        ds.dispose();
    }
}
