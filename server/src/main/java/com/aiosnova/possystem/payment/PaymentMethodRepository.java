package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import com.aiosnova.possystem.payment.PaymentModels.PaymentMethod;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

@Repository
@Profile("database")
public class PaymentMethodRepository {
    private static final RowMapper<PaymentMethod> MAPPER = (rs, index) -> new PaymentMethod(
            rs.getLong("id"), rs.getLong("catalog_id"), rs.getString("name"),
            MethodType.valueOf(rs.getString("method_type")), rs.getInt("display_order"), rs.getBoolean("active"),
            rs.getObject("created_at", LocalDateTime.class).toInstant(ZoneOffset.UTC),
            rs.getObject("updated_at", LocalDateTime.class).toInstant(ZoneOffset.UTC));
    private final JdbcTemplate jdbc;

    public PaymentMethodRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    boolean lockCatalog(Long catalogId) {
        return !jdbc.queryForList("SELECT id FROM pos_catalogs WHERE id = ? FOR UPDATE", Long.class, catalogId).isEmpty();
    }

    List<PaymentMethod> list(Long catalogId, boolean activeOnly) {
        return jdbc.query("SELECT * FROM pos_payment_methods WHERE catalog_id = ?"
                + (activeOnly ? " AND active = TRUE" : "") + " ORDER BY display_order, id", MAPPER, catalogId);
    }

    Optional<PaymentMethod> find(Long catalogId, Long id) {
        return jdbc.query("SELECT * FROM pos_payment_methods WHERE catalog_id = ? AND id = ?", MAPPER, catalogId, id)
                .stream().findFirst();
    }

    Long insert(Long catalogId, PaymentMethodRequest request) {
        int position = jdbc.queryForObject("SELECT COALESCE(MAX(display_order), 0) + 1 FROM pos_payment_methods WHERE catalog_id = ?",
                Integer.class, catalogId);
        var key = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            var statement = connection.prepareStatement("""
                    INSERT INTO pos_payment_methods (catalog_id, name, method_type, display_order)
                    VALUES (?, ?, ?, ?)
                    """, new String[]{"id"});
            statement.setLong(1, catalogId);
            statement.setString(2, request.name().strip());
            statement.setString(3, request.methodType().name());
            statement.setInt(4, position);
            return statement;
        }, key);
        return key.getKey().longValue();
    }

    void update(Long catalogId, Long id, PaymentMethodRequest request) {
        jdbc.update("UPDATE pos_payment_methods SET name = ?, method_type = ? WHERE catalog_id = ? AND id = ?",
                request.name().strip(), request.methodType().name(), catalogId, id);
    }

    void setActive(Long catalogId, Long id, boolean active) {
        jdbc.update("UPDATE pos_payment_methods SET active = ? WHERE catalog_id = ? AND id = ?", active, catalogId, id);
    }

    boolean inUse(Long catalogId, Long id) {
        return !jdbc.queryForList("""
                SELECT 1 FROM pos_payment_tenders WHERE catalog_id = ? AND payment_method_id = ? LIMIT 1
                """, Integer.class, catalogId, id).isEmpty();
    }

    void delete(Long catalogId, Long id) {
        jdbc.update("DELETE FROM pos_payment_methods WHERE catalog_id = ? AND id = ?", catalogId, id);
    }

    void reorder(Long catalogId, List<Long> ids) {
        var positions = new ArrayList<Object[]>();
        for (int i = 0; i < ids.size(); i++) {
            positions.add(new Object[]{i + 1, catalogId, ids.get(i)});
        }
        jdbc.batchUpdate("UPDATE pos_payment_methods SET display_order = ? WHERE catalog_id = ? AND id = ?", positions);
    }
}
