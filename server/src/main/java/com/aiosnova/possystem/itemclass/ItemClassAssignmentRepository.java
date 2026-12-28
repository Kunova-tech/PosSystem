package com.aiosnova.possystem.itemclass;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.DataClassRowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class ItemClassAssignmentRepository {
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final DataClassRowMapper<ItemClassAssignment> mapper = new DataClassRowMapper<>(ItemClassAssignment.class);

    public ItemClassAssignmentRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
    }

    public List<ItemClassAssignment> findByItemId(Long catalogId, Long itemId) {
        return jdbc.query("""
                SELECT * FROM item_class_assignments
                WHERE catalog_id = ? AND item_id = ? ORDER BY display_order, id
                """, mapper, catalogId, itemId);
    }

    public List<ItemClassAssignment> findByCatalogId(Long catalogId) {
        return jdbc.query("""
                SELECT a.* FROM item_class_assignments a
                JOIN items i ON i.catalog_id = a.catalog_id AND i.id = a.item_id
                WHERE a.catalog_id = ? AND i.deleted_at IS NULL
                ORDER BY a.item_id, a.display_order, a.id
                """, mapper, catalogId);
    }

    public void create(Long catalogId, Long itemId, ItemClassAssignmentRequest row) {
        jdbc.update("""
                INSERT INTO item_class_assignments
                    (catalog_id, item_id, class_id, min_selection, max_selection, display_order, pricing_mode)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, catalogId, itemId, row.classId(), row.minSelection(), row.maxSelection(),
                row.displayOrder(), row.pricingMode().name());
    }

    public void update(Long catalogId, Long itemId, ItemClassAssignmentRequest row) {
        jdbc.update("""
                UPDATE item_class_assignments
                SET min_selection = ?, max_selection = ?, display_order = ?, pricing_mode = ?
                WHERE catalog_id = ? AND item_id = ? AND class_id = ?
                """, row.minSelection(), row.maxSelection(), row.displayOrder(), row.pricingMode().name(),
                catalogId, itemId, row.classId());
    }

    public void delete(Long catalogId, Long itemId, Long classId) {
        jdbc.update("""
                DELETE FROM item_class_assignments
                WHERE catalog_id = ? AND item_id = ? AND class_id = ?
                """, catalogId, itemId, classId);
    }

    record Availability(Long classId, ItemClassType classType, String status, int available, int openItems) {}

    public List<Availability> availability(Long catalogId, Set<Long> classIds) {
        return named.query("""
                SELECT c.id AS class_id, c.class_type, c.status,
                       COUNT(CASE WHEN c.status = 'ACTIVE' AND o.status = 'ACTIVE'
                           AND ((c.class_type = 'REMARK' AND o.remark_text IS NOT NULL)
                             OR (c.class_type = 'ITEM' AND child.status = 'ACTIVE'
                                 AND child.deleted_at IS NULL AND child.product_mode = 'ITEM'))
                           THEN 1 END) AS available,
                       COUNT(CASE WHEN child.open_item = TRUE AND child.deleted_at IS NULL THEN 1 END) AS open_items
                FROM item_classes c
                LEFT JOIN item_class_options o ON o.catalog_id = c.catalog_id AND o.class_id = c.id
                LEFT JOIN items child ON child.catalog_id = o.catalog_id AND child.id = o.item_id
                WHERE c.catalog_id = :catalog AND c.id IN (:ids) AND c.deleted_at IS NULL
                GROUP BY c.id, c.class_type, c.status
                """, Map.of("catalog", catalogId, "ids", classIds), new DataClassRowMapper<>(Availability.class));
    }

    // Check inactive links too, so reactivating a parent or option cannot bypass the rule.
    public boolean hasOpenChooserOption(Long catalogId, Long classId, Long childId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM item_class_options o
                    JOIN item_classes c ON c.catalog_id = o.catalog_id AND c.id = o.class_id
                    JOIN item_class_assignments a ON a.catalog_id = o.catalog_id AND a.class_id = o.class_id
                    JOIN items parent ON parent.catalog_id = a.catalog_id AND parent.id = a.item_id
                    JOIN items child ON child.catalog_id = o.catalog_id AND child.id = o.item_id
                    WHERE o.catalog_id = ? AND (o.class_id = ? OR o.item_id = ?)
                      AND a.pricing_mode = 'ITEM_PRICE' AND child.open_item = TRUE
                      AND c.deleted_at IS NULL AND parent.deleted_at IS NULL AND child.deleted_at IS NULL
                )
                """, Boolean.class, catalogId, classId, childId));
    }

    public List<Long> referencingClasses(Long catalogId, Long itemId) {
        return jdbc.queryForList("""
                SELECT o.class_id FROM item_class_options o
                JOIN item_classes c ON c.catalog_id = o.catalog_id AND c.id = o.class_id
                WHERE o.catalog_id = ? AND o.item_id = ? AND c.deleted_at IS NULL
                """, Long.class, catalogId, itemId);
    }

    record Requirement(Long classId, String code, int minSelection) {}

    public List<Requirement> requirements(Long catalogId, Set<Long> classIds) {
        return named.query("""
                SELECT a.class_id, i.code, a.min_selection FROM item_class_assignments a
                JOIN items i ON i.catalog_id = a.catalog_id AND i.id = a.item_id
                WHERE a.catalog_id = :catalog AND a.class_id IN (:ids)
                  AND a.min_selection > 0 AND i.status = 'ACTIVE' AND i.deleted_at IS NULL
                """, Map.of("catalog", catalogId, "ids", classIds), new DataClassRowMapper<>(Requirement.class));
    }

    // Keep item -> class and class -> item links separate to avoid expanding shared classes per parent.
    record Link(Long itemId, Long classId, boolean option) {}

    public List<Link> links(Long catalogId) {
        return jdbc.query("""
                SELECT a.item_id, a.class_id, 0 FROM item_class_assignments a
                JOIN items i ON i.catalog_id = a.catalog_id AND i.id = a.item_id
                WHERE a.catalog_id = ? AND i.deleted_at IS NULL
                UNION ALL
                SELECT o.item_id, o.class_id, 1 FROM item_class_options o
                JOIN item_classes c ON c.catalog_id = o.catalog_id AND c.id = o.class_id
                WHERE o.catalog_id = ? AND o.item_id IS NOT NULL AND c.deleted_at IS NULL
                """, (rs, n) -> new Link(rs.getLong(1), rs.getLong(2), rs.getBoolean(3)), catalogId, catalogId);
    }
}
