package com.aiosnova.possystem.item;

import java.sql.ResultSet;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class ItemRepository {

    private final JdbcTemplate jdbc;

    public ItemRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean codeExists(Long companyId, String code) {
        // Soft-deleted items still reserve their codes.
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM items WHERE company_id = ? AND code = ?)
                """, Boolean.class, companyId, code));
    }

    public boolean codeExistsExcludingItem(Long companyId, String code, Long excludedItemId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM items
                WHERE company_id = ? AND code = ? AND id <> ?)
                """, Boolean.class, companyId, code, excludedItemId));
    }

    public BigDecimal highestNumericCode(Long companyId, String prefix) {
        // Match prefixes literally (including '%' and '_'), using the code
        // column's collation. Deleted item codes still count toward the maximum.
        return jdbc.queryForObject("""
                SELECT COALESCE(MAX(CAST(SUBSTRING(code, CHAR_LENGTH(?) + 1) AS DECIMAL(50, 0))), 0)
                FROM items
                WHERE company_id = ?
                  AND LEFT(code, CHAR_LENGTH(?)) = ?
                  AND SUBSTRING(code, CHAR_LENGTH(?) + 1) REGEXP '^[0-9]+$'
                """, BigDecimal.class, prefix, companyId, prefix, prefix, prefix);
    }

    public List<Item> findAllByCompanyId(Long companyId) {
        return jdbc.query("""
                SELECT *
                FROM items
                WHERE company_id = ?
                    AND deleted_at IS NULL
                ORDER BY code, id
                """,
                this::mapItem,
                companyId);
    }

    public Optional<Item> findById(Long companyId, Long id) {
        List<Item> rows = jdbc.query("""
                SELECT *
                FROM items
                WHERE company_id = ?
                    AND id = ?
                    AND deleted_at IS NULL
                """,
                this::mapItem,
                companyId,
                id);

        return rows.stream().findFirst();
    }

    public boolean nameExists(Long companyId, String name, Long excludedItemId) {
        // Inactive items still reserve their names; soft-deleted items do not.
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM items
                    WHERE company_id = ? AND name = ?
                      AND deleted_at IS NULL
                      AND (? IS NULL OR id <> ?)
                )
                """, Boolean.class, companyId, name, excludedItemId, excludedItemId));
    }

    public Long create(Item item) {
        String sql = """
                INSERT INTO items (
                    company_id,
                    category_id,
                    code,
                    name,
                    description,
                    long_description,
                    short_description,
                    kitchen_description,
                    barcode,
                    uom_code,
                    item_quantity,
                    kitchen_queue,
                    weighing_item,
                    lot_tracking,
                    open_item,
                    status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """;

        KeyHolder keyHolder = new GeneratedKeyHolder();

        jdbc.update(connection -> {
            var statement = connection.prepareStatement(
                    sql,
                    Statement.RETURN_GENERATED_KEYS);

            statement.setLong(1, item.companyId());
            statement.setObject(2, item.categoryId());
            statement.setString(3, item.code());
            statement.setString(4, item.name());
            statement.setString(5, item.description());
            statement.setString(6, item.longDescription());
            statement.setString(7, item.shortDescription());
            statement.setString(8, item.kitchenDescription());
            statement.setString(9, item.barcode());
            statement.setString(10, item.uomCode());
            statement.setBigDecimal(11, item.itemQuantity());
            statement.setString(12, item.kitchenQueue());
            statement.setBoolean(13, item.weighingItem());
            statement.setBoolean(14, item.lotTracking());
            statement.setBoolean(15, item.openItem());
            statement.setString(16, item.status());

            return statement;
        }, keyHolder);

        Number generatedId = keyHolder.getKey();

        if (generatedId == null) {
            throw new IllegalStateException(
                    "Item was inserted but no ID was returned.");
        }

        return generatedId.longValue();
    }

    public int update(Item item) {
        return jdbc.update("""
                UPDATE items
                SET category_id = ?,
                    code = ?,
                    name = ?,
                    description = ?,
                    long_description = ?,
                    short_description = ?,
                    kitchen_description = ?,
                    barcode = ?,
                    uom_code = ?,
                    item_quantity = ?,
                    kitchen_queue = ?,
                    weighing_item = ?,
                    lot_tracking = ?,
                    open_item = ?,
                    status = ?
                WHERE company_id = ?
                    AND id = ?
                    AND deleted_at IS NULL
                """,
                item.categoryId(),
                item.code(),
                item.name(),
                item.description(),
                item.longDescription(),
                item.shortDescription(),
                item.kitchenDescription(),
                item.barcode(),
                item.uomCode(),
                item.itemQuantity(),
                item.kitchenQueue(),
                item.weighingItem(),
                item.lotTracking(),
                item.openItem(),
                item.status(),
                item.companyId(),
                item.id());
    }

    public boolean lockCompany(Long companyId) {
        return !jdbc.queryForList("""
                SELECT id
                FROM companies
                WHERE id = ? AND status = 'ACTIVE'
                FOR UPDATE
                """,
                Long.class,
                companyId).isEmpty();
    }

    public int softDelete(Long companyId, Long id) {
    return jdbc.update("""
            UPDATE items
            SET deleted_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE company_id = ?
              AND id = ?
              AND status = 'INACTIVE'
              AND deleted_at IS NULL
            """,
            companyId,
            id);
    }

    private Item mapItem(ResultSet rs, int rowNum)
            throws SQLException {

        return new Item(
                rs.getLong("id"),
                rs.getLong("company_id"),
                rs.getObject("category_id", Long.class),
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("long_description"),
                rs.getString("short_description"),
                rs.getString("kitchen_description"),
                rs.getString("barcode"),
                rs.getString("uom_code"),
                rs.getBigDecimal("item_quantity"),
                rs.getString("kitchen_queue"),
                rs.getBoolean("weighing_item"),
                rs.getBoolean("lot_tracking"),
                rs.getBoolean("open_item"),
                rs.getString("status"),
                rs.getObject("created_at", LocalDateTime.class),
                rs.getObject("updated_at", LocalDateTime.class));
    }
}
