package com.aiosnova.possystem.itemclass;

import java.sql.Statement;
import java.util.List;
import java.util.Optional;

import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.DataClassRowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class ItemClassRepository {
    private final JdbcTemplate jdbc;
    private final DataClassRowMapper<ItemClass> mapper = new DataClassRowMapper<>(ItemClass.class);

    public ItemClassRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<ItemClassSummary> findAllByCatalogId(Long catalogId) {
        return jdbc.query("""
                SELECT c.*, COALESCE(counts.option_count, 0) AS option_count
                FROM item_classes c
                LEFT JOIN (
                    SELECT catalog_id, class_id, COUNT(*) AS option_count
                    FROM item_class_options
                    WHERE catalog_id = ?
                    GROUP BY catalog_id, class_id
                ) counts ON counts.catalog_id = c.catalog_id AND counts.class_id = c.id
                WHERE c.catalog_id = ? AND c.deleted_at IS NULL
                ORDER BY c.code, c.id
                """, (rs, index) -> new ItemClassSummary(mapper.mapRow(rs, index), rs.getLong("option_count")),
                catalogId, catalogId);
    }

    public Optional<ItemClass> findById(Long catalogId, Long id) {
        return jdbc.query("""
                SELECT * FROM item_classes
                WHERE catalog_id = ? AND id = ? AND deleted_at IS NULL
                """, mapper, catalogId, id).stream().findFirst();
    }

    public Long create(ItemClass value) {
        var keys = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            var statement = connection.prepareStatement("""
                    INSERT INTO item_classes (catalog_id, code, name, class_type, description)
                    VALUES (?, ?, ?, ?, ?)
                    """, Statement.RETURN_GENERATED_KEYS);
            statement.setLong(1, value.catalogId());
            statement.setString(2, value.code());
            statement.setString(3, value.name());
            statement.setString(4, value.classType().name());
            statement.setString(5, value.description());
            return statement;
        }, keys);
        Number id = keys.getKey();
        if (id == null) {
            throw new IllegalStateException("No item class ID returned.");
        }
        return id.longValue();
    }

    public void update(ItemClass value) {
        jdbc.update("""
                UPDATE item_classes
                SET code = ?, name = ?, class_type = ?, description = ?, status = ?
                WHERE catalog_id = ? AND id = ? AND deleted_at IS NULL
                """, value.code(), value.name(), value.classType().name(), value.description(),
                value.status(), value.catalogId(), value.id());
    }

    public boolean hasAssignments(Long catalogId, Long id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_class_assignments a
                    JOIN items i ON i.catalog_id = a.catalog_id AND i.id = a.item_id
                    WHERE a.catalog_id = ? AND a.class_id = ? AND i.deleted_at IS NULL
                )
                """, Boolean.class, catalogId, id));
    }

    public int softDelete(Long catalogId, Long id) {
        return jdbc.update("""
                UPDATE item_classes SET deleted_at = CURRENT_TIMESTAMP
                WHERE catalog_id = ? AND id = ? AND status = 'INACTIVE' AND deleted_at IS NULL
                """, catalogId, id);
    }
}
