package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import com.aiosnova.possystem.item.ItemPriceRequest;
import com.aiosnova.possystem.item.ProductMode;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import static org.junit.jupiter.api.Assertions.*;

class OpenItemPricingTest {
    private JdbcTemplate jdbc;
    private ItemClassAssignmentService service;
    private TransactionTemplate tx;

    @BeforeEach
    void setup() {
        var ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1");
        jdbc = new JdbcTemplate(ds);
        tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
        service = new ItemClassAssignmentService(new ItemClassAssignmentRepository(jdbc));
        jdbc.execute("CREATE TABLE items (id BIGINT, catalog_id BIGINT, code VARCHAR, product_mode VARCHAR, status VARCHAR, open_item BOOLEAN, deleted_at TIMESTAMP)");
        jdbc.execute("CREATE TABLE item_classes (id BIGINT, catalog_id BIGINT, class_type VARCHAR, status VARCHAR, deleted_at TIMESTAMP)");
        jdbc.execute("CREATE TABLE item_class_options (catalog_id BIGINT, class_id BIGINT, item_id BIGINT, status VARCHAR, remark_text VARCHAR)");
        jdbc.execute("""
                CREATE TABLE item_class_assignments (id BIGINT AUTO_INCREMENT, catalog_id BIGINT, item_id BIGINT,
                    class_id BIGINT, min_selection INT, max_selection INT, display_order INT, pricing_mode VARCHAR,
                    created_at TIMESTAMP, updated_at TIMESTAMP)
                """);
        jdbc.update("INSERT INTO items VALUES (10,1,'SET','CHOOSER','ACTIVE',FALSE,NULL), (20,1,'FISH','ITEM','ACTIVE',FALSE,NULL)");
        jdbc.update("INSERT INTO item_classes VALUES (7,1,'ITEM','ACTIVE',NULL)");
        jdbc.update("INSERT INTO item_class_options VALUES (1,7,20,'ACTIVE',NULL)");
    }

    private void assign(PricingMode mode) {
        var product = mode == PricingMode.ITEM_PRICE ? ProductMode.CHOOSER : ProductMode.ITEM;
        service.save(1L, 10L, product, List.of(new ItemPriceRequest(null, "Regular", BigDecimal.ZERO, true)),
                List.of(new ItemClassAssignmentRequest(7L, 1, 1, 0, mode)));
    }

    @Test
    void onlyItemPriceRejectsAnOpenOptionIncludingWhenSwitchingModes() {
        jdbc.update("UPDATE items SET open_item=TRUE WHERE id=20");
        assertThrows(OpenItemPricingConflictException.class, () -> assign(PricingMode.ITEM_PRICE));
        assign(PricingMode.INCLUDED);
        assign(PricingMode.ADDITIONAL_PRICE);
        service.afterOpenItemEnabled(1L, 20L);
        service.afterClassUpdate(1L, 7L, true);
        assertThrows(OpenItemPricingConflictException.class, () -> assign(PricingMode.ITEM_PRICE));
        assertEquals("ADDITIONAL_PRICE", jdbc.queryForObject("SELECT pricing_mode FROM item_class_assignments", String.class));
    }

    @Test
    void enablingOpenItemRollsBackEvenWithAnInactiveChooserButIgnoresDeletedParentsAndOtherCatalogs() {
        assign(PricingMode.ITEM_PRICE);
        jdbc.update("UPDATE items SET status='INACTIVE' WHERE id=10");
        assertThrows(OpenItemPricingConflictException.class, () -> tx.executeWithoutResult(status -> {
            jdbc.update("UPDATE items SET open_item=TRUE WHERE id=20");
            assertDoesNotThrow(() -> service.afterOpenItemEnabled(2L, 20L));
            service.afterOpenItemEnabled(1L, 20L);
        }));
        assertEquals(Boolean.FALSE, jdbc.queryForObject("SELECT open_item FROM items WHERE id=20", Boolean.class));
        jdbc.update("UPDATE items SET deleted_at=CURRENT_TIMESTAMP WHERE id=10");
        jdbc.update("UPDATE items SET open_item=TRUE WHERE id=20");
        service.afterOpenItemEnabled(1L, 20L);
    }

    @Test
    void openItemInAnotherCatalogDoesNotBlockChooserAssignment() {
        jdbc.update("INSERT INTO items VALUES (21,2,'OTHER','ITEM','ACTIVE',TRUE,NULL)");
        jdbc.update("INSERT INTO item_class_options VALUES (2,7,21,'ACTIVE',NULL)");
        assign(PricingMode.ITEM_PRICE);
        service.afterClassUpdate(1L, 7L, true);
    }

    @Test
    void addingAnInactiveOpenOptionToASharedChooserGroupRollsBack() {
        assign(PricingMode.ITEM_PRICE);
        jdbc.update("INSERT INTO items VALUES (21,1,'OPEN','ITEM','ACTIVE',TRUE,NULL)");
        assertThrows(OpenItemPricingConflictException.class, () -> tx.executeWithoutResult(status -> {
            jdbc.update("INSERT INTO item_class_options VALUES (1,7,21,'INACTIVE',NULL)");
            service.afterClassUpdate(1L, 7L, true);
        }));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM item_class_options", Integer.class));
    }
}
