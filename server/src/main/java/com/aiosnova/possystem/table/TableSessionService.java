package com.aiosnova.possystem.table;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** All writes participate in the caller's transaction after it locks the catalog. */
@Service
@Profile("database")
@Transactional(propagation = Propagation.MANDATORY)
public class TableSessionService {
    private final JdbcTemplate jdbc;
    private volatile Boolean available;

    public TableSessionService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean available() {
        if (available == null) {
            available = jdbc.query("SELECT * FROM pos_order_units WHERE 1 = 0", (ResultSetExtractor<Boolean>) rs -> {
                var columns = rs.getMetaData();
                for (int i = 1; i <= columns.getColumnCount(); i++) {
                    if ("session_id".equalsIgnoreCase(columns.getColumnName(i))) return true;
                }
                return false;
            });
        }
        return available;
    }

    public String attachUnpaid(Long catalogId, Long tableId) {
        if (!available()) return null;
        var ids = jdbc.queryForList("""
                SELECT id FROM pos_table_sessions WHERE catalog_id = ? AND table_id = ? AND status = 'OPEN'
                """, String.class, catalogId, tableId);
        String id;
        if (ids.isEmpty()) {
            id = UUID.randomUUID().toString();
            jdbc.update("""
                    INSERT INTO pos_table_sessions (id, catalog_id, table_id) VALUES (?, ?, ?)
                    """, id, catalogId, tableId);
        } else {
            id = ids.getFirst();
        }
        jdbc.update("""
                UPDATE pos_order_units SET session_id = ?
                WHERE catalog_id = ? AND table_id = ? AND payment_status = 'UNPAID' AND session_id IS NULL
                """, id, catalogId, tableId);
        return id;
    }

    public void reconcileAfterRemoval(Long catalogId, Long tableId) {
        reconcileAfterRemoval(catalogId, tableId, null);
    }

    public void reconcileAfterRemoval(Long catalogId, Long tableId, Instant paidAt) {
        if (!available()) return;
        if (!jdbc.queryForList("""
                SELECT 1 FROM pos_order_units WHERE catalog_id = ? AND table_id = ?
                AND payment_status = 'UNPAID' AND session_id IS NULL LIMIT 1
                """, Integer.class, catalogId, tableId).isEmpty()) {
            attachUnpaid(catalogId, tableId);
            return;
        }
        // A complimentary portion still needs to be settled, even when the balance is zero.
        jdbc.update("""
                UPDATE pos_table_sessions SET status = 'CLOSED', closed_at = COALESCE(?, CURRENT_TIMESTAMP), version = version + 1
                WHERE catalog_id = ? AND table_id = ? AND status = 'OPEN'
                  AND NOT EXISTS (SELECT 1 FROM pos_order_units
                                  WHERE catalog_id = ? AND table_id = ? AND payment_status = 'UNPAID')
                """, paidAt == null ? null : LocalDateTime.ofInstant(paidAt, ZoneOffset.UTC),
                catalogId, tableId, catalogId, tableId);
    }
}
