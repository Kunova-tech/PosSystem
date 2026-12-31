package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import com.aiosnova.possystem.payment.PaymentResponses.HistoryEntry;
import com.aiosnova.possystem.payment.PaymentResponses.HistoryPage;
import com.aiosnova.possystem.payment.PaymentResponses.Tender;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
@Profile("database")
public class PaymentHistoryRepository {
    private final NamedParameterJdbcTemplate jdbc;

    public PaymentHistoryRepository(JdbcTemplate jdbc) {
        this.jdbc = new NamedParameterJdbcTemplate(jdbc);
    }

    private record Totals(long count, BigDecimal amount) {}

    HistoryPage list(Long catalogId, String keyword, LocalDateTime start, LocalDateTime end,
                     Long methodId, PaymentHistoryService.Kind kind, int page, int size, String timeZone) {
        var params = new MapSqlParameterSource("catalog", catalogId);
        String amount = "p.total_amount";
        String source = " FROM pos_payments p ";
        if (methodId != null) {
            // One method can occur several times on a split receipt. Count only its applied amount.
            source += """
                    JOIN (SELECT catalog_id, payment_id, SUM(applied_amount) AS applied
                          FROM pos_payment_tenders
                          WHERE catalog_id = :catalog AND payment_method_id = :method
                          GROUP BY catalog_id, payment_id) m
                      ON m.catalog_id = p.catalog_id AND m.payment_id = p.id
                    """;
            amount = "m.applied";
            params.addValue("method", methodId);
        }
        source += " WHERE p.catalog_id = :catalog";
        if (kind == PaymentHistoryService.Kind.FREE) {
            source += " AND p.total_amount = 0";
        } else if (kind == PaymentHistoryService.Kind.MIXED) {
            source += """
                     AND (SELECT COUNT(DISTINCT t.payment_method_id) FROM pos_payment_tenders t
                          WHERE t.catalog_id = p.catalog_id AND t.payment_id = p.id) > 1
                    """;
        }
        if (start != null) {
            source += " AND p.paid_at >= :start";
            params.addValue("start", start);
        }
        if (end != null) {
            source += " AND p.paid_at < :end";
            params.addValue("end", end);
        }
        if (!keyword.isEmpty()) {
            source += """
                     AND (LOCATE(LOWER(:keyword), LOWER(p.receipt_number)) > 0 OR EXISTS (
                         SELECT 1 FROM pos_order_units u
                         LEFT JOIN pos_orders h ON h.catalog_id = u.catalog_id AND h.id = u.order_id
                         WHERE u.catalog_id = p.catalog_id AND u.payment_id = p.id AND u.payment_status = 'PAID'
                           AND (LOCATE(LOWER(:keyword), LOWER(u.item_name)) > 0
                             OR LOCATE(LOWER(:keyword), LOWER(h.order_code)) > 0)))
                    """;
            params.addValue("keyword", keyword);
        }
        var totals = jdbc.queryForObject("SELECT COUNT(*), COALESCE(SUM(" + amount + "), 0)" + source,
                params, (rs, index) -> new Totals(rs.getLong(1), rs.getBigDecimal(2)));
        long offset = (page - 1L) * size;
        if (offset >= totals.count()) {
            return new HistoryPage(page, size, totals.count(), totals.amount(), List.of(), timeZone);
        }

        // Page receipts before joining their tender lines so a page cannot cut a receipt in two.
        String sql = """
                SELECT r.*, t.payment_method_id, t.method_name, t.method_type, t.applied_amount, t.received_amount
                FROM (SELECT p.id, p.catalog_id, p.receipt_number, p.paid_at, p.table_name, p.cashier_name,
                             p.total_amount, %s AS matched_amount
                      %s ORDER BY p.paid_at DESC, p.id DESC LIMIT :size OFFSET :offset) r
                LEFT JOIN pos_payment_tenders t ON t.catalog_id = r.catalog_id AND t.payment_id = r.id
                ORDER BY r.paid_at DESC, r.id DESC, t.display_order
                """.formatted(amount, source);
        params.addValue("size", size).addValue("offset", offset);
        return jdbc.query(sql, params, rs -> {
            var items = new ArrayList<HistoryEntry>();
            boolean more = rs.next();
            while (more) {
                var id = rs.getString("id");
                var tenders = new ArrayList<Tender>();
                items.add(new HistoryEntry(id, rs.getString("receipt_number"),
                        rs.getObject("paid_at", LocalDateTime.class).toInstant(ZoneOffset.UTC),
                        rs.getString("table_name"), rs.getString("cashier_name"), rs.getBigDecimal("total_amount"),
                        rs.getBigDecimal("matched_amount"), tenders));
                do {
                    var method = rs.getObject("payment_method_id", Long.class);
                    if (method != null) {
                        var applied = rs.getBigDecimal("applied_amount");
                        var received = rs.getBigDecimal("received_amount");
                        tenders.add(new Tender(method, rs.getString("method_name"),
                                MethodType.valueOf(rs.getString("method_type")), applied, received, received.subtract(applied)));
                    }
                    more = rs.next();
                } while (more && id.equals(rs.getString("id")));
            }
            return new HistoryPage(page, size, totals.count(), totals.amount(), items, timeZone);
        });
    }
}
