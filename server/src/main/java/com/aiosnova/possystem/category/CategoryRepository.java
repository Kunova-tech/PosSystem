package com.aiosnova.possystem.category;

import org.springframework.context.annotation.Profile;

import java.sql.ResultSet;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.sql.Statement;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

@Profile("database")
@Repository
public class CategoryRepository {
    private final JdbcTemplate jdbc;

    public CategoryRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean codeExists(Long catalogId, String code) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM categories WHERE catalog_id = ? AND code = ?)
                """, Boolean.class, catalogId, code));
    }

    public BigDecimal highestNumericCode(Long catalogId) {
        return jdbc.queryForObject("""
                SELECT COALESCE(MAX(CAST(code AS DECIMAL(50, 0))), 0)
                FROM categories
                WHERE catalog_id = ? AND code REGEXP '^[0-9]+$'
                """, BigDecimal.class, catalogId);
    }

    public List<Category> findAllByCatalogId(Long catalogId) {
        return jdbc.query("""
                SELECT *
                FROM categories
                WHERE catalog_id = ?
                ORDER BY display_order, id
                """,
                this::mapCategory,
                catalogId);
    }

    public List<Category> findAllShared() {
        return jdbc.query("SELECT * FROM categories ORDER BY display_order, id", this::mapCategory);
    }

    public Optional<Category> findSharedById(Long id) {
        return jdbc.query("SELECT * FROM categories WHERE id = ?", this::mapCategory, id).stream().findFirst();
    }

    public List<Category> findItemCategories(Long catalogId) {
        return jdbc.query("""
                WITH RECURSIVE item_categories (id, parent_id) AS (
                    SELECT category.id, category.parent_id
                    FROM item_catalogs listing
                    JOIN items item ON item.id = listing.item_id AND item.deleted_at IS NULL
                    JOIN categories category ON category.id = item.category_id
                    WHERE listing.catalog_id = ? AND listing.enabled
                    UNION DISTINCT
                    SELECT parent.id, parent.parent_id
                    FROM categories parent JOIN item_categories child ON child.parent_id = parent.id
                )
                SELECT category.*
                FROM categories category JOIN item_categories included ON included.id = category.id
                ORDER BY category.display_order, category.id
                """, this::mapCategory, catalogId);
    }

    public Optional<Category> findById(Long catalogId, Long id) {
        List<Category> rows = jdbc.query("""
                SELECT *
                FROM categories
                WHERE catalog_id = ? AND id = ?
                """,
                this::mapCategory,
                catalogId,
                id);

        return rows.stream().findFirst();
    }

    public Long create(Category category) {
        String sql = """
                    INSERT INTO categories(
                    catalog_id, parent_id, code, name,
                    description, item_prefix, display_order, status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """;

        KeyHolder keyHolder = new GeneratedKeyHolder();

        jdbc.update(connection -> {
            var statement = connection.prepareStatement(
                    sql,
                    Statement.RETURN_GENERATED_KEYS);

            statement.setLong(1, category.catalogId());
            statement.setObject(2, category.parentId());
            statement.setString(3, category.code());
            statement.setString(4, category.name());
            statement.setString(5, category.description());
            statement.setString(6, category.itemPrefix());
            statement.setInt(7, category.displayOrder());
            statement.setString(8, category.status());

            return statement;
        }, keyHolder);

        Number generatedId = keyHolder.getKey();

        if (generatedId == null) {
            throw new IllegalStateException(
                    "Category was inserted but no ID was returned.");
        }

        return generatedId.longValue();
    }

    public int update(Category category) {
        return jdbc.update("""
                    UPDATE categories
                    SET parent_id = ?,
                        code = ?,
                        name = ?,
                        description = ?,
                        item_prefix = ?,
                        display_order = ?,
                        status = ?
                    WHERE catalog_id = ? AND id = ?
                """,
                category.parentId(),
                category.code(),
                category.name(),
                category.description(),
                category.itemPrefix(),
                category.displayOrder(),
                category.status(),
                category.catalogId(),
                category.id());
    }

    public int delete(Long catalogId, Long id) {
        return jdbc.update("""
                    DELETE FROM categories
                    WHERE catalog_id = ? AND id = ?
                """, catalogId, id);
    }

    public int nextDisplayOrder(Long catalogId, Long parentId) {
        return jdbc.queryForObject("""
                SELECT COALESCE(MAX(display_order), -1) + 1
                FROM categories
                WHERE catalog_id = ? AND parent_id <=> ?
                """,
                Integer.class,
                catalogId,
                parentId);
    }

    public boolean lockActiveCatalog(Long catalogId) {
    return !jdbc.queryForList("""
            SELECT catalog.id
            FROM pos_catalogs AS catalog
            LEFT JOIN companies AS company
                ON company.id = catalog.company_id
            LEFT JOIN company_groups AS company_group
                ON company_group.id = catalog.group_id
            WHERE catalog.id = ?
              AND (
                  company.status = 'ACTIVE'
                  OR company_group.status = 'ACTIVE'
              )
            FOR UPDATE
            """,
            Long.class,
            catalogId).isEmpty();
}

    public boolean hasChildren(Long catalogId, Long categoryId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1
                    FROM categories
                    WHERE catalog_id = ? AND parent_id = ?
                )
                """,
                Boolean.class,
                catalogId,
                categoryId));
    }

    public List<Long> findSiblingIds(Long catalogId, Long parentId) {
        return jdbc.queryForList("""
                        SELECT id
                        FROM categories
                        WHERE catalog_id = ? AND parent_id <=> ?
                        ORDER BY display_order, id
                """, Long.class, catalogId, parentId);
    }

    public int updateDisplayOrder(
            Long catalogId,
            Long parentId,
            Long id,
            int displayOrder) {
        return jdbc.update("""
                UPDATE categories
                SET display_order = ?
                WHERE catalog_id = ?
                    AND parent_id <=> ?
                    AND id = ?
                """,
                displayOrder,
                catalogId,
                parentId,
                id);
    }

    private Category mapCategory(ResultSet rs, int rowNum)
            throws SQLException {

        return new Category(
                rs.getLong("id"),
                rs.getLong("catalog_id"),
                rs.getObject("parent_id", Long.class),
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("item_prefix"),
                rs.getInt("display_order"),
                rs.getString("status"),
                rs.getObject("created_at", LocalDateTime.class),
                rs.getObject("updated_at", LocalDateTime.class));
    }
}
