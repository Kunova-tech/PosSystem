package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.order.OrderModels.OptionSnapshot;
import com.aiosnova.possystem.payment.PaymentResponses.Unit;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
@Profile("database")
public class PaymentSelectionRepository {
    record Portion(UUID id, int version, BigDecimal price, String tableName) {}
    record SessionLink(String sessionId, boolean open) {}

    private final NamedParameterJdbcTemplate jdbc;

    public PaymentSelectionRepository(JdbcTemplate jdbc) {
        this.jdbc = new NamedParameterJdbcTemplate(jdbc);
    }

    boolean hasUnpaid(Long catalogId, Long tableId) {
        return !jdbc.queryForList("""
                SELECT 1 FROM pos_order_units WHERE catalog_id = :catalog AND table_id = :tableId
                AND payment_status = 'UNPAID' LIMIT 1
                """, Map.of("catalog", catalogId, "tableId", tableId), Integer.class).isEmpty();
    }

    List<SessionLink> unpaidSessions(Long catalogId, Long tableId) {
        return jdbc.query("""
                SELECT DISTINCT u.session_id, s.id AS open_id
                FROM pos_order_units u LEFT JOIN pos_table_sessions s
                    ON s.catalog_id = u.catalog_id AND s.table_id = u.table_id
                    AND s.id = u.session_id AND s.status = 'OPEN'
                WHERE u.catalog_id = :catalog AND u.table_id = :tableId AND u.payment_status = 'UNPAID'
                """, Map.of("catalog", catalogId, "tableId", tableId),
                (rs, index) -> new SessionLink(rs.getString("session_id"), rs.getString("open_id") != null));
    }

    List<Unit> checkoutUnits(Long catalogId, Long tableId, String sessionId) {
        return snapshots("u.table_id = :tableId AND u.payment_status = 'UNPAID' AND u.payment_id IS NULL",
                Map.of("catalog", catalogId, "session", sessionId, "tableId", tableId));
    }

    List<Unit> receiptUnits(Long catalogId, String sessionId, String paymentId) {
        return snapshots("u.payment_id = :payment AND u.payment_status = 'PAID'",
                Map.of("catalog", catalogId, "session", sessionId, "payment", paymentId));
    }

    private List<Unit> snapshots(String filter, Map<String, Object> parameters) {
        return jdbc.query("""
                SELECT u.id, u.version, u.order_id, h.order_code, u.item_id, u.item_code, u.item_name,
                       u.unit_price, u.item_remark, o.class_id, o.option_id, o.option_item_id,
                       o.class_name, o.option_name, o.pricing_mode, o.price
                FROM pos_order_units u
                LEFT JOIN pos_orders h ON h.catalog_id = u.catalog_id AND h.id = u.order_id
                LEFT JOIN pos_order_unit_options o ON o.catalog_id = u.catalog_id AND o.unit_id = u.id
                WHERE u.catalog_id = :catalog AND u.session_id = :session AND %s
                ORDER BY u.unit_number, u.id, o.id
                """.formatted(filter), parameters, rs -> {
            var units = new ArrayList<Unit>();
            boolean more = rs.next();
            while (more) {
                if (rs.getString("order_code") == null) {
                    throw new IllegalStateException("Missing order snapshot for payment portion.");
                }
                String id = rs.getString("id");
                var options = new ArrayList<OptionSnapshot>();
                var unit = new Unit(id, rs.getInt("version"), rs.getString("order_id"), rs.getString("order_code"),
                        rs.getLong("item_id"), rs.getString("item_code"), rs.getString("item_name"),
                        rs.getBigDecimal("unit_price"), rs.getString("item_remark"), options);
                do {
                    if (rs.getObject("option_id") != null) {
                        options.add(new OptionSnapshot(rs.getLong("class_id"), rs.getLong("option_id"),
                                rs.getObject("option_item_id", Long.class), rs.getString("class_name"),
                                rs.getString("option_name"), rs.getString("pricing_mode"), rs.getBigDecimal("price")));
                    }
                    more = rs.next();
                } while (more && id.equals(rs.getString("id")));
                units.add(unit);
            }
            return List.copyOf(units);
        });
    }

    List<Portion> unpaid(Long catalogId, PaymentRequest request) {
        return jdbc.query("""
                SELECT u.id, u.version, u.unit_price, t.name AS table_name
                FROM pos_order_units u
                JOIN pos_table_sessions s ON s.catalog_id = u.catalog_id
                    AND s.id = u.session_id AND s.table_id = u.table_id
                JOIN dining_tables t ON t.catalog_id = s.catalog_id AND t.id = s.table_id
                WHERE u.catalog_id = :catalog AND u.table_id = :tableId AND u.session_id = :session
                    AND s.status = 'OPEN' AND t.status = 'ACTIVE'
                    AND u.payment_status = 'UNPAID' AND u.payment_id IS NULL AND u.id IN (:ids)
                """, Map.of("catalog", catalogId, "tableId", request.tableId(),
                        "session", request.sessionId().toString(),
                        "ids", request.units().stream().map(unit -> unit.id().toString()).toList()),
                (rs, index) -> new Portion(UUID.fromString(rs.getString("id")), rs.getInt("version"),
                        rs.getBigDecimal("unit_price"), rs.getString("table_name")));
    }
}
