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
public class ItemClassOptionRepository {
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate namedJdbc;

    public ItemClassOptionRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.namedJdbc = new NamedParameterJdbcTemplate(jdbc);
    }

    public List<ItemClassOption> findByClassId(Long catalogId, Long classId) {
        return jdbc.query("""
                SELECT * FROM item_class_options
                WHERE catalog_id = ? AND class_id = ?
                ORDER BY display_order, id
                """, new DataClassRowMapper<>(ItemClassOption.class), catalogId, classId);
    }

    public List<SelectableItem> findSelectableItems(Long catalogId) {
        return jdbc.query("""
                SELECT id, catalog_id, code, name FROM items
                WHERE catalog_id = ? AND status = 'ACTIVE' AND deleted_at IS NULL
                  AND product_mode = 'ITEM'
                ORDER BY code, id
                """, new DataClassRowMapper<>(SelectableItem.class), catalogId);
    }

    public int countSelectableItems(Long catalogId, Set<Long> ids) {
        return namedJdbc.queryForObject("""
                SELECT COUNT(*) FROM items
                WHERE catalog_id = :catalogId AND id IN (:ids)
                  AND status = 'ACTIVE' AND deleted_at IS NULL AND product_mode = 'ITEM'
                """, Map.of("catalogId", catalogId, "ids", ids), Integer.class);
    }

    public void create(Long catalogId, Long classId, ItemClassOptionRequest option) {
        jdbc.update("""
                INSERT INTO item_class_options
                    (catalog_id, class_id, item_id, remark_text, additional_price, display_order, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, catalogId, classId, option.itemId(), option.remarkText(), option.additionalPrice(),
                option.displayOrder(), option.status());
    }

    public void update(Long catalogId, Long classId, ItemClassOptionRequest option) {
        jdbc.update("""
                UPDATE item_class_options
                SET item_id = ?, remark_text = ?, additional_price = ?, display_order = ?, status = ?
                WHERE catalog_id = ? AND class_id = ? AND id = ?
                """, option.itemId(), option.remarkText(), option.additionalPrice(),
                option.displayOrder(), option.status(), catalogId, classId, option.id());
    }

    public void delete(Long catalogId, Long classId, Long id) {
        jdbc.update("""
                DELETE FROM item_class_options WHERE catalog_id = ? AND class_id = ? AND id = ?
                """, catalogId, classId, id);
    }
}
